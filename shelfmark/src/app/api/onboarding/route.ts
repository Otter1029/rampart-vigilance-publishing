// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sqlOne, withTransaction } from "@/lib/db";
import { json, readJson, text } from "@/lib/http";
import { ensureStoreReady } from "@/lib/seed";
import { canIdentityClaimFlagship, signedInEmail } from "@/lib/flagship-owners";
import { provisionNewStore } from "@/lib/tenant-provision";
import { normalizeHex } from "@/lib/branding";
import { clearTenantContext, runWithTenant } from "@/lib/tenant-context";
import { resolveStoreWebAddress } from "@/lib/store-web-address";
import { ensureOwnerStaffAccount, resolveRequestIdentity } from "@/lib/staff-auth";
import { claimFlagshipStore, flagshipIsOpen, flagshipStoreStatus, storeWebAddressTaken } from "@/lib/onboarding-flagship";
import { mutationGuard } from "@/lib/request-guard";
import { PILOT_NO_SIGNUPS, singleStorePilotOn } from "@/lib/pilot";
import { rejectIfIpLimited } from "@/lib/rate-limit";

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
  await ensureStoreReady();
  const identity = await resolveRequestIdentity(request);
  if (identity instanceof Response) return identity;
  const viewerEmail = signedInEmail(identity.email);
  const viewerName = (identity.name ?? "").trim();
  if (!viewerEmail) return signInRequired(viewerName);
  return runWithTenant({ userSub: identity.sub, storeId: null, role: null }, async () => {
    const membership = await sqlOne(`select id from store_memberships where user_sub = $1 limit 1`, [identity.sub]);
    const flagship = await flagshipStoreStatus();
    return json({
      member: Boolean(membership),
      flagshipOpen: flagshipIsOpen(flagship),
      canClaimFlagship: canIdentityClaimFlagship(identity),
      viewer: viewerName || "Signed in",
      viewerEmail,
      viewerName,
    });
  });
}

export async function POST(request: Request) {
  await ensureStoreReady();
  const limited = await rejectIfIpLimited(request, "onboarding-ip", 12);
  if (limited) return limited;
  const identity = await resolveRequestIdentity(request);
  if (identity instanceof Response) return identity;
  const blocked = await mutationGuard(request);
  if (blocked) return blocked;
  if (identity.stage === "preview") return json({ error: "Preview is read-only." }, 403);
  const viewerEmail = signedInEmail(identity.email);
  if (!viewerEmail) return signInRequired((identity.name ?? "").trim());

  const body = await readJson(request);
  const action = text(body.action) || "create";

  return runWithTenant({ userSub: identity.sub, storeId: null, role: null }, async () => {
    const existing = await sqlOne(`select id from store_memberships where user_sub = $1 limit 1`, [identity.sub]);

    if (action === "claim-flagship") {
      if (!canIdentityClaimFlagship(identity)) {
        return json({ error: "This account cannot claim the flagship store." }, 403);
      }
      if (existing) return json({ error: "This account already belongs to a store." }, 409);
      const claimed = await withTransaction(async (query) => {
        await query(`select app_private.staff_lock_email($1)`, [viewerEmail]);
        return claimFlagshipStore(query, identity.sub, identity.name || null);
      });
      if (claimed === "ok") {
        await ensureOwnerStaffAccount();
        return json({ ok: true, claimed: "flagship" });
      }
      if (claimed === "already_member") return json({ error: "This account already belongs to a store." }, 409);
      if (claimed === "already_claimed") {
        return json({ error: "The flagship store already has an owner. Ask that owner to add you." }, 403);
      }
      return json({ error: "Flagship store is not configured." }, 500);
    }

    if (singleStorePilotOn()) return json({ error: PILOT_NO_SIGNUPS }, 403);
    if (existing) return json({ error: "This account already belongs to a store." }, 409);

    const display = text(body.display_name);
    const address = text(body.address);
    if (!display || !address) {
      return json({ error: "Store name and address are required." }, 400);
    }
    const resolved = await resolveStoreWebAddress({
      displayName: display,
      requested: text(body.slug),
      isTaken: storeWebAddressTaken,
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
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
