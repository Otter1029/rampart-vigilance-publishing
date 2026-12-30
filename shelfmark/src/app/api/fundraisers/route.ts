// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "@/lib/db";
import { json, readJson, text, intOrNull } from "@/lib/http";
import { FLAGSHIP_REWARD_TIERS } from "@/lib/loyalty-math";
import { requireManager, requireWriter, withStaff } from "@/lib/staff";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
    return withStaff(request, async (session) => {
    const campaigns = await sql(
      `select c.*, p.in_store_raised_cents, p.combined_raised_cents
       from fundraiser_campaigns c
       join fundraiser_campaign_progress p on p.store_id = c.store_id and p.fundraiser_campaign_id = c.id
       where c.store_id = $1
       order by c.created_at desc`,
      [session.store.id],
    );
    const active = campaigns.find((row) => (row as { status: string }).status === "ACTIVE") as { id: string } | undefined;
    const milestones = active
      ? await sql(`select * from fundraiser_milestones where store_id = $1 and fundraiser_campaign_id = $2 order by sort_order`, [session.store.id, active.id])
      : [];
    const supporters = active
      ? await sqlOne<{ n: string }>(
          `select count(distinct customer_id)::text as n from fundraiser_contributions
           where store_id = $1 and fundraiser_campaign_id = $2 and customer_id is not null`,
          [session.store.id, active.id],
        )
      : null;
    const week = active
      ? await sqlOne<{ n: string }>(
          `select coalesce(sum(amount_cents),0)::text as n from fundraiser_contributions
           where store_id = $1 and fundraiser_campaign_id = $2 and contributed_at >= now() - interval '7 days'`,
          [session.store.id, active.id],
        )
      : null;
    return json({
      campaigns,
      milestones,
      rewardTiers: FLAGSHIP_REWARD_TIERS,
      supporterCount: Number(supporters?.n ?? 0),
      weekCents: Number(week?.n ?? 0),
    });
  });
}

export async function POST(request: Request) {
    return withStaff(request, async (session) => {
    const blocked = requireWriter(session) ?? requireManager(session);
    if (blocked) return blocked;
    const body = await readJson(request);
    const code = text(body.campaign_code);
    const title = text(body.title);
    const goal = intOrNull(body.goal_cents) ?? 0;
    if (!code || !title || goal <= 0) return json({ error: "Enter a campaign code, title, and goal." }, 400);
    const row = await sqlOne(
      `insert into fundraiser_campaigns (store_id, campaign_code, title, platform, goal_cents, status, round_up_enabled)
       values ($1,$2,$3,$4,$5,'DRAFT',$6) returning *`,
      [session.store.id, code, title, text(body.platform) || "OTHER", goal, body.round_up_enabled === true],
    );
    return json({ campaign: row }, 201);
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
