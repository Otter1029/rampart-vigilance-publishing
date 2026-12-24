// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { json, readJson, text } from "@/lib/http";
import { ensurePaymentProviders, savePaymentProvider } from "@/lib/payment-providers";
import type { PaymentProviderName } from "@/lib/payments";
import { requireSameOrigin } from "@/lib/request-guard";
import { requireOwnerManager } from "@/lib/staff-roles";
import { requireStaffStore } from "@/lib/staff-store";

export const dynamic = "force-dynamic";

const PROVIDERS = new Set(["SQUARE", "STRIPE_CONNECT", "EXTERNAL_TERMINAL"]);

export async function GET(request: Request) {
  const session = await requireStaffStore(request);
  if (session instanceof Response) return session;
  const blocked = requireOwnerManager(session);
  if (blocked) return blocked;
  const providers = await ensurePaymentProviders(session.storeId);
  return json({
    providers: providers.map((row) => ({ ...row, encrypted_config: undefined })),
    sandbox: true,
    live_charges: false,
    live_gated: true,
  });
}

export async function PUT(request: Request) {
  if (!(await requireSameOrigin(request))) {
    return json({ error: "This request did not come from the CypressBound app.", code: "CSRF_FAILED" }, 403);
  }
  const session = await requireStaffStore(request, true);
  if (session instanceof Response) return session;
  const blocked = requireOwnerManager(session);
  if (blocked) return blocked;
  const body = await readJson(request);
  const provider = text(body.provider).toUpperCase();
  if (!PROVIDERS.has(provider)) return json({ error: "Choose Square, Stripe Connect, or External Terminal." }, 400);
  if (text(body.mode).toUpperCase() === "LIVE") {
    return json({ error: "Live card charges stay gated until store-owner onboarding and go-live approval.", code: "LIVE_PAYMENTS_GATED" }, 409);
  }
  const feeBps = body.platform_fee_bps === undefined ? undefined : Number(body.platform_fee_bps);
  const feeFixed = body.platform_fee_fixed_cts === undefined ? undefined : Number(body.platform_fee_fixed_cts);
  if (feeBps !== undefined && (!Number.isInteger(feeBps) || feeBps < 0 || feeBps > 500)) {
    return json({ error: "Platform fee bps must be between 0 and 500." }, 400);
  }
  if (feeFixed !== undefined && (!Number.isInteger(feeFixed) || feeFixed < 0 || feeFixed > 500)) {
    return json({ error: "Platform fee cents must be between 0 and 500." }, 400);
  }
  const providers = await savePaymentProvider({
    storeId: session.storeId,
    provider: provider as PaymentProviderName,
    isDefault: body.is_default === true ? true : undefined,
    isEnabled: typeof body.is_enabled === "boolean" ? body.is_enabled : undefined,
    connectedAccountId: text(body.connected_account_id) || undefined,
    terminalLocationId: text(body.terminal_location_id) || undefined,
    platformFeeBps: feeBps,
    platformFeeFixedCts: feeFixed,
    actor: session.userSub,
  });
  return json({ providers, sandbox: true, live_charges: false });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
