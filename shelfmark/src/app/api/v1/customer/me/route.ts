// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "@/lib/db";
import { readJson, text } from "@/lib/http";
import { withCustomer } from "@/lib/customer-auth";
import { creditBalances } from "@/lib/crm";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
    return withCustomer(request, async (claims) => {
    const account = await sqlOne<{
      id: string;
      email_normalized: string;
      display_name: string | null;
      avatar_key: string | null;
      reading_genres: unknown;
      format_prefs: unknown;
      newsletter_opt_in: boolean;
      customer_id: string | null;
    }>(
      `select id, email_normalized, display_name, avatar_key, reading_genres, format_prefs, newsletter_opt_in, customer_id
       from customer_accounts where store_id = $1 and id = $2`,
      [claims.store_id, claims.sub],
    );
    if (!account) return Response.json({ error: "Account not found." }, { status: 404 });
    const customer = account.customer_id
      ? await sqlOne<{ id: string; points_balance: number; qualifying_spend_cents: number; tier_name: string | null }>(
        `select c.id, c.points_balance, c.qualifying_spend_cents, t.tier_name
         from customers c left join loyalty_tiers t on t.id = c.current_tier_id
         where c.store_id = $1 and c.id = $2`,
        [claims.store_id, account.customer_id],
      )
      : await sqlOne<{ id: string; points_balance: number; qualifying_spend_cents: number; tier_name: string | null }>(
        `select c.id, c.points_balance, c.qualifying_spend_cents, t.tier_name
         from customers c left join loyalty_tiers t on t.id = c.current_tier_id
         where c.store_id = $1 and c.email_normalized = $2`,
        [claims.store_id, account.email_normalized],
      );
    const balances = customer ? await creditBalances(claims.store_id, customer.id) : { TRADE_IN: 0, LOYALTY_REWARD: 0, COFFEE_PERK: 0 };
    const holds = await sql(
      `select request_id, title, status, request_type from customer_wishlists
       where store_id = $1 and lower(coalesce(email, '')) = $2
       order by date_requested desc limit 20`,
      [claims.store_id, account.email_normalized],
    );
    const contributions = customer
      ? await sql(
        `select amount_cents, reward_tier_code, created_at from fundraiser_contributions
         where store_id = $1 and customer_id = $2 order by created_at desc limit 20`,
        [claims.store_id, customer.id],
      )
      : [];
    const history = customer
      ? await sql(
        `select credit_bucket, entry_type, amount_cents, note, created_at from store_credit_ledger
         where store_id = $1 and customer_id = $2 order by created_at desc limit 20`,
        [claims.store_id, customer.id],
      )
      : [];
    const store = await sqlOne<{ coffee_bar_live: boolean; display_name: string }>(
      `select coffee_bar_live, display_name from stores where id = $1`,
      [claims.store_id],
    );
    const nextTier = await sqlOne<{ tier_name: string; min_annual_spend_cents: number }>(
      `select tier_name, min_annual_spend_cents from loyalty_tiers
       where store_id = $1 and min_annual_spend_cents > $2
       order by min_annual_spend_cents asc limit 1`,
      [claims.store_id, customer?.qualifying_spend_cents ?? 0],
    );
    return Response.json({
      account,
      customer,
      balances,
      holds,
      contributions,
      history,
      coffee_bar_live: store?.coffee_bar_live === true,
      coffee_note: store?.coffee_bar_live ? "Coffee perk credit can be used when the coffee bar is open." : "Coffee perk credit is held until the coffee bar opens.",
      nextTier,
      storeName: store?.display_name ?? "The Printed Page",
    });
  });
}

export async function PATCH(request: Request) {
    return withCustomer(request, async (claims) => {
    const body = await readJson(request);
    const genres = Array.isArray(body.reading_genres) ? body.reading_genres.filter((value) => typeof value === "string").slice(0, 12) : null;
    const formats = Array.isArray(body.format_prefs) ? body.format_prefs.filter((value) => typeof value === "string").slice(0, 8) : null;
    await sql(
      `update customer_accounts set
         display_name = coalesce(nullif($3, ''), display_name),
         reading_genres = coalesce($4::jsonb, reading_genres),
         format_prefs = coalesce($5::jsonb, format_prefs),
         updated_at = now()
       where store_id = $1 and id = $2`,
      [claims.store_id, claims.sub, text(body.display_name), genres ? JSON.stringify(genres) : null, formats ? JSON.stringify(formats) : null],
    );
    return Response.json({ ok: true });
  });
}

export async function DELETE(request: Request) {
    return withCustomer(request, async (claims) => {
    const account = await sqlOne<{ email_normalized: string; customer_id: string | null; avatar_key: string | null }>(
      `select email_normalized, customer_id, avatar_key from customer_accounts where store_id = $1 and id = $2`,
      [claims.store_id, claims.sub],
    );
    if (!account) return Response.json({ error: "Account not found." }, { status: 404 });
    const anon = `deleted-${claims.sub}@invalid.local`;
    await sql(
      `update customer_accounts set email_normalized = $3, password_hash = null, display_name = 'Deleted customer',
         avatar_key = null, avatar_content_type = null, reading_genres = '[]'::jsonb, format_prefs = '[]'::jsonb,
         newsletter_opt_in = false, deleted_at = now(), updated_at = now()
       where store_id = $1 and id = $2`,
      [claims.store_id, claims.sub, anon],
    );
    await sql(
      `update customers set display_name = 'Deleted customer', email_normalized = null, phone_e164 = null, notes = null, updated_at = now()
       where store_id = $1 and (id = $2 or email_normalized = $3)`,
      [claims.store_id, account.customer_id, account.email_normalized],
    );
    await sql(
      `update inquiries set contact_name = 'Deleted customer', contact_email_normalized = null, contact_phone_e164 = null
       where store_id = $1 and contact_email_normalized = $2`,
      [claims.store_id, account.email_normalized],
    );
    await sql(
      `update customer_wishlists set customer_name = 'Deleted customer', email = null, phone = null
       where store_id = $1 and lower(coalesce(email, '')) = $2`,
      [claims.store_id, account.email_normalized],
    );
    await sql(`update customer_refresh_tokens set revoked_at = now() where store_id = $1 and account_id = $2 and revoked_at is null`, [claims.store_id, claims.sub]);
    return Response.json({ ok: true, deleted: true });
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
