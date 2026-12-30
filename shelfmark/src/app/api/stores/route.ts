// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { assertWritable, withSession } from "@/lib/auth";
import { json, readJson, text } from "@/lib/http";
import { provisionNewStore } from "@/lib/tenant-provision";
import { setTenantContext } from "@/lib/tenant-context";
import { resolveStoreWebAddress } from "@/lib/store-web-address";
import { storeWebAddressTaken } from "@/lib/onboarding-flagship";
import { PILOT_NO_SIGNUPS, singleStorePilotOn } from "@/lib/pilot";
import { rejectIfIpLimited } from "@/lib/rate-limit";
import { ensureStoreReady } from "@/lib/seed";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
    await ensureStoreReady();
    const limited = await rejectIfIpLimited(request, "stores-ip", 12);
    if (limited) return limited;
    return withSession(request, async (session) => {
    const blocked = assertWritable(session);
    if (blocked) return blocked;
    if (session.role !== "OWNER") return json({ error: "Only an owner can add a store." }, 403);
    if (singleStorePilotOn()) return json({ error: PILOT_NO_SIGNUPS }, 403);
    const body = await readJson(request);
    const display = text(body.display_name);
    const address = text(body.address);
    if (!display || !address) return json({ error: "Store name and address are required." }, 400);
    const resolved = await resolveStoreWebAddress({
      displayName: display,
      requested: text(body.slug),
      isTaken: storeWebAddressTaken,
    });
    if ("error" in resolved) return json({ error: resolved.error }, resolved.status);
    try {
      const provisioned = await provisionNewStore({
        userSub: session.identity.sub,
        displayName: display,
        slug: resolved.slug,
        address,
        legalEntityName: text(body.legal_entity_name) || display,
        sampleCatalog: body.sample_catalog !== false,
      });
      setTenantContext({ userSub: session.identity.sub, storeId: provisioned.store.id });
      return json({ store: provisioned.store, publicKey: provisioned.publicKey });
    } catch {
      return json({ error: "Could not create the store." }, 500);
    }
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
