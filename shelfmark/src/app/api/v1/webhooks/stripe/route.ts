// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { ingestBillingWebhook, verifyStripeSignature } from "@/lib/billing-webhook";
import { stripeWebhookSandbox } from "@/lib/stripe-billing";
import { clearTenantContext } from "@/lib/tenant-context";

export const dynamic = "force-dynamic";

const MAX_BODY = 256_000;

export async function POST(request: Request) {
  clearTenantContext();
  const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim() ?? "";
  if (!secret) {
    return Response.json({ error: "STRIPE_WEBHOOK_NOT_CONFIGURED" }, { status: 503 });
  }

  const raw = await request.text();
  if (raw.length > MAX_BODY) {
    return Response.json({ error: "Payload too large" }, { status: 413 });
  }
  const verified = verifyStripeSignature(secret, raw, request.headers.get("stripe-signature"));
  if (!verified.ok) {
    return Response.json({ error: "Signature not verified", code: "STRIPE_SIGNATURE_INVALID" }, { status: 403 });
  }

  let payload: { id?: unknown } = {};
  try {
    payload = JSON.parse(raw) as { id?: unknown };
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }
  if (typeof payload.id !== "string" || !payload.id) {
    return Response.json({ error: "Missing event id" }, { status: 400 });
  }

  const sandbox = stripeWebhookSandbox();
  let result: Awaited<ReturnType<typeof ingestBillingWebhook>>;
  try {
    result = await ingestBillingWebhook(raw, sandbox);
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (/invalid input syntax for type uuid/i.test(message)) {
      return Response.json({ error: "INVALID_STORE_ID" }, { status: 400 });
    }
    throw error;
  }
  if (result.invalidStoreId) {
    return Response.json({ error: "INVALID_STORE_ID" }, { status: 400 });
  }
  if (result.status === "FAILED") {
    return Response.json({ error: "Could not record that billing event." }, { status: 400 });
  }
  if (result.alreadyProcessed) {
    return Response.json({ ok: true, already_processed: true, sandbox, live_charges: false });
  }
  return Response.json({
    ok: true,
    already_processed: false,
    sandbox,
    live_charges: false,
    status: result.status,
  });
}
