// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { StripeConnectTerminalAdapter } from "@/lib/payments";
import { clearTenantContext } from "@/lib/tenant-context";

export const dynamic = "force-dynamic";

const MAX_BODY = 256_000;

export async function POST(request: Request) {
  clearTenantContext();
  const raw = await request.text();
  if (raw.length > MAX_BODY) {
    return Response.json({ error: "Payload too large" }, { status: 413 });
  }
  const adapter = new StripeConnectTerminalAdapter();
  const result = await adapter.verifyAndHandleWebhook(raw, request.headers.get("stripe-signature") ?? "");
  if (!result.ok) {
    return Response.json({ error: result.error ?? "Webhook rejected" }, { status: result.status });
  }
  return Response.json({
    ok: true,
    already_processed: Boolean(result.alreadyProcessed),
    sandbox: true,
    live_charges: false,
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
