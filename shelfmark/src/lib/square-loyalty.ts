// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "./db";
import { matchCustomer, postFundraiserContribution, postSalePoints, upsertCustomer, createInquiry } from "./crm";

type Money = { amount?: number };

function cents(value: unknown): number {
  if (!value || typeof value !== "object") return 0;
  const amount = (value as Money).amount;
  return typeof amount === "number" ? amount : 0;
}

export async function ingestSquareLoyaltyEvent(storeId: string, eventType: string, payload: Record<string, unknown>): Promise<void> {
  const data = payload.data && typeof payload.data === "object" ? (payload.data as Record<string, unknown>) : {};
  const object = data.object && typeof data.object === "object" ? (data.object as Record<string, unknown>) : {};

  if (eventType === "customer.created" || eventType === "customer.updated") {
    const customer = (object.customer && typeof object.customer === "object" ? object.customer : object) as Record<string, unknown>;
    const squareId = typeof customer.id === "string" ? customer.id : "";
    if (!squareId) return;
    const email = typeof customer.email_address === "string" ? customer.email_address : null;
    const phone = typeof customer.phone_number === "string" ? customer.phone_number : null;
    const existingSquare = await matchCustomer(storeId, { squareCustomerId: squareId });
    const byContact = await matchCustomer(storeId, { email, phone });
    if (!existingSquare && byContact && byContact.square_customer_id && byContact.square_customer_id !== squareId) {
      await createInquiry({
        storeId,
        channel: "IN_STORE",
        category: "LOYALTY_CREDIT",
        subject: "Customer match review",
        body: "A Square customer update matched a different local customer. Staff should review before merging.",
        status: "NEW",
        senderType: "SYSTEM",
      });
      return;
    }
    const version = typeof customer.version === "number" ? customer.version : null;
    const saved = await upsertCustomer(storeId, {
      displayName: typeof customer.given_name === "string" ? customer.given_name : null,
      email,
      phone,
      squareCustomerId: squareId,
      loyaltyEnrolled: true,
    });
    if (version !== null) {
      await sql(
        `update customers set square_version = $3, square_synced_at = now()
         where store_id = $1 and id = $2 and (square_version is null or square_version <= $3)`,
        [storeId, saved.id, version],
      );
    }
    return;
  }

  if (eventType === "payment.updated" || eventType === "payment.created") {
    const payment = (object.payment && typeof object.payment === "object" ? object.payment : object) as Record<string, unknown>;
    const status = typeof payment.status === "string" ? payment.status : typeof payment.state === "string" ? payment.state : "";
    if (status !== "COMPLETED") return;
    const paymentId = typeof payment.id === "string" ? payment.id : "";
    if (!paymentId) return;
    const orderId = typeof payment.order_id === "string" ? payment.order_id : null;
    const customerSquareId = typeof payment.customer_id === "string" ? payment.customer_id : null;
    const net = Math.max(0, cents(payment.amount_money) - cents(payment.tip_money));
    if (customerSquareId) {
      const customer = await matchCustomer(storeId, { squareCustomerId: customerSquareId })
        ?? await upsertCustomer(storeId, { squareCustomerId: customerSquareId, loyaltyEnrolled: true });
      await postSalePoints({ storeId, customerId: customer.id, netPaidCents: net, paymentId, orderId });
    }
    const roundUp = cents(payment.round_up_money) || (typeof payment.round_up_cents === "number" ? payment.round_up_cents : 0);
    if (roundUp > 0) {
      const campaign = await sqlOne<{ id: string }>(
        `select id from fundraiser_campaigns where store_id = $1 and status = 'ACTIVE'`,
        [storeId],
      );
      if (campaign) {
        const customer = customerSquareId ? await matchCustomer(storeId, { squareCustomerId: customerSquareId }) : null;
        const posted = await postFundraiserContribution({
          storeId,
          campaignId: campaign.id,
          source: "ROUND_UP",
          amountCents: roundUp,
          idempotencyKey: `sqpay:${paymentId}:ROUND_UP`,
          actor: "square",
          customerId: customer?.id ?? null,
          squareOrderId: orderId,
          squarePaymentId: paymentId,
        });
        if (!posted.ok) return;
      }
    }
    return;
  }

  if (eventType === "refund.updated") {
    const refund = (object.refund && typeof object.refund === "object" ? object.refund : object) as Record<string, unknown>;
    if (refund.status !== "COMPLETED") return;
    const refundId = typeof refund.id === "string" ? refund.id : "";
    const paymentId = typeof refund.payment_id === "string" ? refund.payment_id : "";
    if (!refundId || !paymentId) return;
    const sale = await sqlOne<{ customer_id: string; points_delta: number; qualifying_spend_cents: number }>(
      `select customer_id, points_delta, qualifying_spend_cents from loyalty_ledger
       where store_id = $1 and square_payment_id = $2 and entry_type in ('SQUARE_SALE','ONLINE_ORDER')`,
      [storeId, paymentId],
    );
    if (!sale) return;
    await sql(
      `insert into loyalty_ledger (
         store_id, customer_id, entry_type, points_delta, qualifying_spend_cents, square_payment_id, idempotency_key, reason
       ) values ($1,$2,'REFUND_REVERSAL',$3,$4,$5,$6,'Square refund')
       on conflict (store_id, idempotency_key) do nothing`,
      [storeId, sale.customer_id, -sale.points_delta, -sale.qualifying_spend_cents, paymentId, `sqrefund:${refundId}`],
    );
  }
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
