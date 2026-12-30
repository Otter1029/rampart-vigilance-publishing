// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "@/lib/db";
import { isUuid, json, readJson, text } from "@/lib/http";
import { seedStoreBranding } from "@/lib/branding";
import { requireCustomDomain } from "@/lib/entitlements";
import { lookupVerificationTxt, safeHostname, txtRecordsContain, verificationToken } from "@/lib/custom-domains";
import { requireStaffStore, type StaffStoreSession } from "@/lib/staff-store";
import { runWithTenant } from "@/lib/tenant-context";

export const dynamic = "force-dynamic";

async function requireOwnerPro(request: Request, mutation = false): Promise<StaffStoreSession | Response> {
  const session = await requireStaffStore(request, mutation);
  if (session instanceof Response) return session;
  if (session.role !== "OWNER") return json({ error: "Only an owner can manage custom domains." }, 403);
  return runWithTenant(
    { userSub: session.userSub, storeId: session.storeId, role: session.role },
    async () => {
      await seedStoreBranding(session.storeId, session.displayName, session.address);
      const blocked = await requireCustomDomain(session.storeId);
      if (blocked) return blocked;
      return session;
    },
  );
}

function withOwnerTenant(session: StaffStoreSession, handler: () => Promise<Response>): Promise<Response> {
  return runWithTenant(
    { userSub: session.userSub, storeId: session.storeId, role: session.role },
    handler,
  );
}

export async function GET(request: Request) {
  const session = await requireOwnerPro(request);
  if (session instanceof Response) return session;
  return withOwnerTenant(session, async () => {
    const domains = await sql<{ id: string; hostname: string; verification_txt: string; status: string; verified_at: string | null }>(
      `select id, hostname, verification_txt, status, verified_at
         from store_custom_domains where store_id = $1 order by hostname`,
      [session.storeId],
    );
    const verifyHost = safeHostname(new URL(request.url).searchParams.get("verify") ?? "");
    if (verifyHost) {
      const row = domains.find((item) => item.hostname === verifyHost);
      if (!row) return json({ error: "That hostname is not on this store." }, 404);
      const records = await lookupVerificationTxt(verifyHost);
      const matched = txtRecordsContain(records, row.verification_txt);
      return json({ domains, verify: { hostname: verifyHost, matched, records: records.map((item) => item.join("")) } });
    }
    return json({ domains });
  });
}

export async function POST(request: Request) {
  const session = await requireOwnerPro(request, true);
  if (session instanceof Response) return session;
  return withOwnerTenant(session, async () => {
    const body = await readJson(request);
    if (text(body.action) === "verify") {
      const hostname = safeHostname(text(body.hostname));
      if (!hostname) return json({ error: "Enter a valid hostname such as shop.example.com." }, 400);
      const row = await sqlOne<{ id: string; verification_txt: string }>(
        `select id, verification_txt from store_custom_domains where store_id = $1 and hostname = $2`,
        [session.storeId, hostname],
      );
      if (!row) return json({ error: "That hostname is not on this store." }, 404);
      const records = await lookupVerificationTxt(hostname);
      if (!txtRecordsContain(records, row.verification_txt)) {
        return json({ error: "The DNS TXT record is not visible yet.", matched: false }, 409);
      }
      await sql(
        `update store_custom_domains set status = 'VERIFIED', verified_at = now(), updated_at = now() where store_id = $1 and id = $2`,
        [session.storeId, row.id],
      );
      return json({ ok: true, status: "VERIFIED" });
    }
    const hostname = safeHostname(text(body.hostname));
    if (!hostname) return json({ error: "Enter a valid hostname such as shop.example.com." }, 400);
    const token = verificationToken();
    try {
      const row = await sqlOne<{ id: string; hostname: string; verification_txt: string; status: string }>(
        `insert into store_custom_domains (store_id, hostname, verification_txt, status)
         values ($1,$2,$3,'PENDING_DNS')
         returning id, hostname, verification_txt, status`,
        [session.storeId, hostname, token],
      );
      return json({ ok: true, domain: row, txt_host: hostname, txt_value: token });
    } catch {
      return json({ error: "That hostname is already in use." }, 409);
    }
  });
}

export async function DELETE(request: Request) {
  const session = await requireOwnerPro(request, true);
  if (session instanceof Response) return session;
  return withOwnerTenant(session, async () => {
    const body = await readJson(request).catch(() => ({} as Record<string, unknown>));
    const id = text(body.id) || new URL(request.url).searchParams.get("id") || "";
    if (!id) return json({ error: "Choose a domain to remove." }, 400);
    if (!isUuid(id)) return json({ error: "Choose a valid domain to remove." }, 400);
    await sql(`delete from store_custom_domains where store_id = $1 and id = $2`, [session.storeId, id]);
    return json({ ok: true });
  });
}
