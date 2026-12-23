// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { ingestBillingWebhook, verifyStripeSignature } from "@/lib/billing-webhook";
import { clearTenantContext } from "@/lib/tenant-context";

export const dynamic = "force-dynamic";

const MAX_BODY = 256_000;

export async function POST(request: Request) {
  clearTenantContext();
  const raw = await request.text();
  if (raw.length > MAX_BODY) {
    return Response.json({ error: "Payload too large" }, { status: 413 });
  }
  const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim() ?? "";
  const sandbox = !secret;
  if (secret) {
    const verified = verifyStripeSignature(secret, raw, request.headers.get("stripe-signature"));
    if (!verified.ok) {
      return Response.json({ error: "Signature not verified", code: "STRIPE_SIGNATURE_INVALID" }, { status: 403 });
    }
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

  const result = await ingestBillingWebhook(raw, sandbox);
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
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
