// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { json } from "@/lib/http";
import { ensurePaymentProviders } from "@/lib/payment-providers";
import { createSandboxConnectionToken } from "@/lib/payments";
import { requireSameOrigin } from "@/lib/request-guard";
import { requireOwnerManager } from "@/lib/staff-roles";
import { requireStaffStore } from "@/lib/staff-store";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!(await requireSameOrigin(request))) {
    return json({ error: "This request did not come from the CypressBound app.", code: "CSRF_FAILED" }, 403);
  }
  const session = await requireStaffStore(request, true);
  if (session instanceof Response) return session;
  const blocked = requireOwnerManager(session);
  if (blocked) return blocked;
  const providers = await ensurePaymentProviders(session.storeId);
  const stripe = providers.find((row) => row.provider === "STRIPE_CONNECT");
  if (!stripe?.is_enabled) return json({ error: "Stripe Connect is not enabled for this store." }, 409);
  return json({
    connection_token: createSandboxConnectionToken(session.storeId, stripe.terminal_location_id),
    connected_account_id: stripe.connected_account_id,
    terminal_location_id: stripe.terminal_location_id,
    sandbox: true,
    live_charges: false,
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
