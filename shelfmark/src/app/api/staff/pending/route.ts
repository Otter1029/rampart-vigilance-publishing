// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { requireSameOrigin } from "@/lib/request-guard";
import { ensureStoreReady } from "@/lib/seed";
import { isUuid, json, readJson, text } from "@/lib/http";
import { acceptPendingStaffInvite, listPendingStaffInvites, resolveRequestIdentity } from "@/lib/staff-auth";
import { PILOT_OTHER_STORE } from "@/lib/pilot";
import { runWithTenant } from "@/lib/tenant-context";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  await ensureStoreReady();
  const identity = await resolveRequestIdentity(request);
  if (identity instanceof Response) return identity;
  return runWithTenant({ userSub: identity.sub, storeId: null, role: null }, async () => (
    json({ invites: await listPendingStaffInvites(identity.sub) })
  ));
}

export async function POST(request: Request) {
  if (!(await requireSameOrigin(request))) {
    return json({ error: "This request did not come from the CypressBound app." }, 403);
  }
  await ensureStoreReady();
  const identity = await resolveRequestIdentity(request);
  if (identity instanceof Response) return identity;
  const body = await readJson(request);
  const storeId = text(body.store_id);
  if (!isUuid(storeId)) return json({ error: "Choose a store invite." }, 400);
  return runWithTenant({ userSub: identity.sub, storeId: null, role: null }, async () => {
    const result = await acceptPendingStaffInvite(identity.sub, storeId);
    if (result === "password_required") {
      return json({ error: "Sign in with your own password before accepting this invite." }, 400);
    }
    if (result === "pilot_blocked") {
      return json({ error: PILOT_OTHER_STORE }, 409);
    }
    if (result !== "ok") return json({ error: "That store invite is no longer waiting." }, 400);
    return json({ ok: true, message: "You joined that store." });
  });
}
