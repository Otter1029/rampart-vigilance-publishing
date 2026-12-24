// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { assertWritable, withSession } from "@/lib/auth";
import { sqlOne } from "@/lib/db";
import { json, readJson, text } from "@/lib/http";
import { provisionNewStore } from "@/lib/tenant-provision";
import { setTenantContext } from "@/lib/tenant-context";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
    return withSession(request, async (session) => {
    const blocked = assertWritable(session);
    if (blocked) return blocked;
    if (session.role !== "OWNER") return json({ error: "Only an owner can add a store." }, 403);
    const body = await readJson(request);
    const display = text(body.display_name);
    const slug = text(body.slug).toLowerCase();
    const address = text(body.address);
    if (!display || !/^[a-z0-9-]+$/.test(slug) || !address) return json({ error: "Store name, slug, and address are required." }, 400);
    if (slug === "the-printed-page-ingram") return json({ error: "That store slug is reserved for the flagship shop." }, 403);
    const taken = await sqlOne(`select id from stores where slug = $1`, [slug]);
    if (taken) return json({ error: "That store slug is already in use." }, 409);
    try {
      const provisioned = await provisionNewStore({
        userSub: session.identity.sub,
        displayName: display,
        slug,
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
