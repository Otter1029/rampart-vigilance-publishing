// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { requireIdentity } from "../../../../cursor/identity";
import { sqlOne, withTransaction } from "@/lib/db";
import { json, readJson, text } from "@/lib/http";
import { ensureStoreReady } from "@/lib/seed";
import { canIdentityClaimFlagship, signedInEmail } from "@/lib/flagship-owners";
import { provisionNewStore } from "@/lib/tenant-provision";
import { normalizeHex } from "@/lib/branding";
import { clearTenantContext } from "@/lib/tenant-context";
import { resolveStoreWebAddress } from "@/lib/store-web-address";
import { localDevIdentity } from "@/lib/auth";

export const dynamic = "force-dynamic";

function signInRequired(viewerName = ""): Response {
  return json({
    error: "Sign in with a verified store account.",
    needsSignIn: true,
    viewerEmail: "",
    viewerName,
  }, 401);
}

export async function GET(request: Request) {
  const identity = await requireIdentity(request);
  if (identity instanceof Response) return identity;
  if (identity.simulated && !localDevIdentity()) {
    return json({ error: "Sign in with a verified store account." }, 401);
  }
  await ensureStoreReady();
  const viewerEmail = signedInEmail(identity.email);
  const viewerName = (identity.name ?? "").trim();
  if (!viewerEmail) return signInRequired(viewerName);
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
    canClaimFlagship: canIdentityClaimFlagship(identity),
    viewer: viewerName || "Signed in",
    viewerEmail,
    viewerName,
  });
}

export async function POST(request: Request) {
  const identity = await requireIdentity(request);
  if (identity instanceof Response) return identity;
  if (identity.simulated && !localDevIdentity()) {
    return json({ error: "Sign in with a verified store account." }, 401);
  }
  await ensureStoreReady();
  if (identity.stage === "preview") return json({ error: "Preview is read-only." }, 403);
  const viewerEmail = signedInEmail(identity.email);
  if (!viewerEmail) return signInRequired((identity.name ?? "").trim());

  const body = await readJson(request);
  const action = text(body.action) || "create";
  const existing = await sqlOne(`select id from store_memberships where user_sub = $1 limit 1`, [identity.sub]);

  if (action === "claim-flagship") {
    if (!canIdentityClaimFlagship(identity)) {
      return json({ error: "This account cannot claim the flagship store." }, 403);
    }
    if (existing) return json({ error: "This account already belongs to a store." }, 409);
    const claimed = await withTransaction(async (query) => {
      await query(`select pg_advisory_xact_lock(805847716)`);
      const flagship = (await query<{ id: string }>(`select id from stores where is_flagship = true limit 1 for update`))[0];
      if (!flagship) return { error: "Flagship store is not configured.", status: 500 };
      const members = (await query<{ n: string }>(`select count(*)::text as n from store_memberships where store_id = $1`, [flagship.id]))[0];
      if (Number(members?.n ?? 0) > 0) return { error: "The flagship store already has an owner. Ask that owner to add you.", status: 403 };
      await query(
        `insert into store_memberships (user_sub, store_id, role, display_name) values ($1,$2,'OWNER',$3)`,
        [identity.sub, flagship.id, identity.name || null],
      );
      return { ok: true as const };
    });
    if ("error" in claimed) return json({ error: claimed.error }, claimed.status);
    return json({ ok: true, claimed: "flagship" });
  }

  if (existing) return json({ error: "This account already belongs to a store." }, 409);

  const display = text(body.display_name);
  const address = text(body.address);
  if (!display || !address) {
    return json({ error: "Store name and address are required." }, 400);
  }
  const resolved = await resolveStoreWebAddress({
    displayName: display,
    requested: text(body.slug),
    isTaken: async (slug) => Boolean(await sqlOne(`select id from stores where slug = $1`, [slug])),
  });
  if ("error" in resolved) return json({ error: resolved.error }, resolved.status);

  const primary = normalizeHex(text(body.primary_hex) || "#173B2D", "#173B2D");
  const accent = normalizeHex(text(body.accent_hex) || "#C59B27", "#C59B27");
  const surface = normalizeHex(text(body.surface_hex) || "#F6F2E8", "#F6F2E8");
  const ink = normalizeHex(text(body.ink_hex) || "#18221D", "#18221D");
  if (!primary || !accent || !surface || !ink) {
    return json({ error: "Use 6-digit hex colors such as #173B2D." }, 400);
  }

  try {
    const provisioned = await provisionNewStore({
      userSub: identity.sub,
      displayName: display,
      slug: resolved.slug,
      address,
      legalEntityName: text(body.legal_entity_name) || display,
      tagline: text(body.tagline) || null,
      primaryHex: primary,
      accentHex: accent,
      surfaceHex: surface,
      inkHex: ink,
      sampleCatalog: body.sample_catalog !== false,
      buybackPreset: text(body.buyback_preset) || "DEFAULT_144",
    });
    return json({ ok: true, ...provisioned });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not create the store.";
    if (/unique|duplicate/i.test(message)) return json({ error: "That store web address is already in use." }, 409);
    return json({ error: "Could not create the store." }, 500);
  } finally {
    clearTenantContext();
  }
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
