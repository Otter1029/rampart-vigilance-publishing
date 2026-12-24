// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sqlOne } from "@/lib/db";
import { isUuid, json, readJson, text, intOrNull } from "@/lib/http";
import { postFundraiserContribution } from "@/lib/crm";
import { requireIntentKey, requireWriter, withStaff } from "@/lib/staff";

export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
    return withStaff(request, async (session) => {
    const blocked = requireWriter(session);
    if (blocked) return blocked;
    const { id } = await context.params;
    if (!isUuid(id)) return json({ error: "Campaign not found." }, 404);
    const campaign = await sqlOne<{ id: string; round_up_enabled: boolean }>(
      `select id, round_up_enabled from fundraiser_campaigns where store_id = $1 and id = $2 and status = 'ACTIVE'`,
      [session.store.id, id],
    );
    if (!campaign) return json({ error: "No active campaign." }, 404);
    const body = await readJson(request);
    const amount = intOrNull(body.round_up_cents) ?? intOrNull(body.amount_cents) ?? 0;
    if (amount <= 0) return json({ error: "Enter a round-up amount." }, 400);
    const key = requireIntentKey(request);
    if (key instanceof Response) return key;
    const orderId = text(body.square_order_id) || `counter-${key}`;
    const posted = await postFundraiserContribution({
      storeId: session.store.id,
      campaignId: id,
      source: "ROUND_UP",
      amountCents: amount,
      idempotencyKey: key,
      actor: session.identity.sub,
      customerId: text(body.customer_id) || null,
      squareOrderId: orderId,
    });
    if (!posted.ok) return json({ error: posted.error }, posted.status);
    const progress = await sqlOne(
      `select * from fundraiser_campaign_progress where store_id = $1 and fundraiser_campaign_id = $2`,
      [session.store.id, id],
    );
    return json({ contributionId: posted.contributionId, customerId: posted.customerId, progress });
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
