// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "@/lib/db";
import { isUuid, json, readJson, text, intOrNull } from "@/lib/http";
import { postFundraiserContribution } from "@/lib/crm";
import { requireIntentKey, requireStaff, requireWriter } from "@/lib/staff";

export const dynamic = "force-dynamic";

const SOURCES = new Set(["PLATFORM_PLEDGE", "IN_STORE_PRESALE", "MANUAL", "ROUND_UP"]);

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const session = await requireStaff(request);
  if (session instanceof Response) return session;
  const { id } = await context.params;
  if (!isUuid(id)) return json({ error: "Campaign not found." }, 404);
  const rows = await sql(
    `select fc.*, c.display_name
     from fundraiser_contributions fc
     left join customers c on c.store_id = fc.store_id and c.id = fc.customer_id
     where fc.store_id = $1 and fc.fundraiser_campaign_id = $2
     order by fc.contributed_at desc limit 50`,
    [session.store.id, id],
  );
  return json({ contributions: rows });
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const session = await requireStaff(request);
  if (session instanceof Response) return session;
  const blocked = requireWriter(session);
  if (blocked) return blocked;
  const { id } = await context.params;
  if (!isUuid(id)) return json({ error: "Campaign not found." }, 404);
  const campaign = await sqlOne(`select id from fundraiser_campaigns where store_id = $1 and id = $2`, [session.store.id, id]);
  if (!campaign) return json({ error: "Campaign not found." }, 404);
  const body = await readJson(request);
  const source = text(body.source) || "MANUAL";
  const amount = intOrNull(body.amount_cents) ?? 0;
  if (!SOURCES.has(source) || amount <= 0) return json({ error: "Enter a contribution amount and source." }, 400);
  const key = requireIntentKey(request);
  if (key instanceof Response) return key;
  const posted = await postFundraiserContribution({
    storeId: session.store.id,
    campaignId: id,
    source,
    amountCents: amount,
    idempotencyKey: key,
    actor: session.identity.sub,
    customerId: text(body.customer_id) || null,
    email: text(body.email) || null,
    phone: text(body.phone) || null,
    displayName: text(body.display_name) || null,
    rewardTierCode: text(body.reward_tier_code) || null,
  });
  if (!posted.ok) return json({ error: posted.error }, posted.status);
  return json({ contributionId: posted.contributionId, customerId: posted.customerId }, 201);
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
