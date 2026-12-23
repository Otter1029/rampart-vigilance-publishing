// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { randomUUID } from "node:crypto";
import { assertWritable, requireSession } from "@/lib/auth";
import { sql, sqlOne } from "@/lib/db";
import { json, readJson, text } from "@/lib/http";
import { seedMilestone2 } from "@/lib/milestone2-seed";
import { seedVendors } from "@/lib/seed";
import { seedStoreBranding } from "@/lib/branding";
import { setTenantContext } from "@/lib/tenant-context";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const session = await requireSession(request);
  if (session instanceof Response) return session;
  const blocked = assertWritable(session);
  if (blocked) return blocked;
  if (session.role !== "OWNER") return json({ error: "Only an owner can add a store." }, 403);
  const body = await readJson(request);
  const display = text(body.display_name);
  const slug = text(body.slug).toLowerCase();
  const address = text(body.address);
  if (!display || !/^[a-z0-9-]+$/.test(slug) || !address) return json({ error: "Store name, slug, and address are required." }, 400);
  const storeId = randomUUID();
  setTenantContext({ userSub: session.identity.sub, storeId });
  const store = await sqlOne<{ id: string }>(
    `insert into stores (id, slug, display_name, legal_entity_name, address, tax_rate_bps, timezone, is_flagship, square_location_name)
     values ($1,$2,$3,$4,$5,$6,'America/Chicago', false, $3) returning id`,
    [storeId, slug, display, text(body.legal_entity_name) || display, address, typeof body.tax_rate_bps === "number" ? body.tax_rate_bps : 825],
  );
  if (!store) return json({ error: "Could not create the store." }, 500);
  await sql(`insert into store_settings (store_id) values ($1)`, [store.id]);
  await seedVendors(store.id);
  const publicKey = await seedMilestone2(store.id);
  await sql(`insert into store_memberships (user_sub, store_id, role, display_name) values ($1,$2,'OWNER',$3)`, [
    session.identity.sub,
    store.id,
    session.identity.name || null,
  ]);
  await seedStoreBranding(store.id, display, address);
  return json({ store, publicKey });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
