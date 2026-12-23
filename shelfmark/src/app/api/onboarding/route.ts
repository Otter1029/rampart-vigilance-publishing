// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { requireIdentity } from "../../../../cursor/identity";
import { sql, sqlOne } from "@/lib/db";
import { json, readJson, text } from "@/lib/http";
import { seedMilestone2 } from "@/lib/milestone2-seed";
import { ensureStoreReady, seedVendors } from "@/lib/seed";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const identity = await requireIdentity(request);
  if (identity instanceof Response) return identity;
  await ensureStoreReady();
  const membership = await sqlOne(`select id from store_memberships where user_sub = $1 limit 1`, [identity.sub]);
  const flagship = await sqlOne<{ members: string }>(
    `select count(m.id)::text as members
     from stores s
     left join store_memberships m on m.store_id = s.id
     where s.is_flagship = true`,
  );
  return json({
    member: Boolean(membership),
    flagshipOpen: Number(flagship?.members ?? 0) === 0,
    viewer: identity.name || "Signed in",
  });
}

export async function POST(request: Request) {
  const identity = await requireIdentity(request);
  if (identity instanceof Response) return identity;
  await ensureStoreReady();
  if (identity.stage === "preview") return json({ error: "Preview is read-only." }, 403);
  const existing = await sqlOne(`select id from store_memberships where user_sub = $1 limit 1`, [identity.sub]);
  if (existing) return json({ error: "This account already belongs to a store." }, 409);

  const body = await readJson(request);
  const action = text(body.action) || "create";

  if (action === "claim-flagship") {
    const flagship = await sqlOne<{ id: string }>(`select id from stores where is_flagship = true limit 1`);
    if (!flagship) return json({ error: "Flagship store is not configured." }, 500);
    const members = await sqlOne<{ n: string }>(`select count(*)::text as n from store_memberships where store_id = $1`, [flagship.id]);
    if (Number(members?.n ?? 0) > 0) return json({ error: "The flagship store already has an owner. Ask that owner to add you." }, 403);
    await sql(
      `insert into store_memberships (user_sub, store_id, role, display_name) values ($1,$2,'OWNER',$3)`,
      [identity.sub, flagship.id, identity.name || null],
    );
    return json({ ok: true, claimed: "flagship" });
  }

  const display = text(body.display_name);
  const slug = text(body.slug).toLowerCase();
  const address = text(body.address);
  if (!display || !/^[a-z0-9-]+$/.test(slug) || !address) {
    return json({ error: "Store name, slug, and address are required." }, 400);
  }
  const taken = await sqlOne(`select id from stores where slug = $1`, [slug]);
  if (taken) return json({ error: "That store slug is already in use." }, 409);
  const store = await sqlOne<{ id: string }>(
    `insert into stores (slug, display_name, legal_entity_name, address, tax_rate_bps, timezone, is_flagship, square_location_name)
     values ($1,$2,$3,$4,825,'America/Chicago', false, $2) returning id`,
    [slug, display, text(body.legal_entity_name) || display, address],
  );
  if (!store) return json({ error: "Could not create the store." }, 500);
  await sql(`insert into store_settings (store_id) values ($1)`, [store.id]);
  await seedVendors(store.id);
  const publicKey = await seedMilestone2(store.id);
  await sql(`insert into store_memberships (user_sub, store_id, role, display_name) values ($1,$2,'OWNER',$3)`, [
    identity.sub,
    store.id,
    identity.name || null,
  ]);
  return json({ ok: true, store, publicKey });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
