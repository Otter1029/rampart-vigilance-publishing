// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "@/lib/db";
import { withCustomer } from "@/lib/customer-auth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
    return withCustomer(request, async (claims) => {
    const account = await sqlOne<{ reading_genres: string[] | string; format_prefs: string[] | string }>(
      `select reading_genres, format_prefs from customer_accounts where store_id = $1 and id = $2`,
      [claims.store_id, claims.sub],
    );
    const genres = Array.isArray(account?.reading_genres) ? account.reading_genres : [];
    const formats = Array.isArray(account?.format_prefs) ? account.format_prefs : [];
    const genreNeedles = genres.flatMap((genre) => genreNeedlesFor(genre));
    const formatNeedles = formats.flatMap((format) => [`%${format}%`]);
    const picks = await sql(
      `select id, title, author, isbn_13, retail_price_cents, qty_on_hand, category, binding, item_type
       from catalog_items
       where store_id = $1 and archived_at is null and is_sample = false and qty_on_hand > 0
         and sku not like 'RECON-%'
         and (
           cardinality($2::text[]) = 0
           or category ilike any ($2::text[])
           or buyback_category ilike any ($2::text[])
           or title ilike any ($2::text[])
         )
         and (
           cardinality($3::text[]) = 0
           or binding ilike any ($3::text[])
           or item_type ilike any ($3::text[])
         )
       order by title
       limit 12`,
      [claims.store_id, genreNeedles, formatNeedles],
    );
    const store = await sqlOne<{ display_name: string }>(`select display_name from stores where id = $1`, [claims.store_id]);
    return Response.json({ title: `In-Stock Picks at ${store?.display_name || "this store"}`, picks });
  });
}

function genreNeedlesFor(genre: string): string[] {
  const key = genre.trim().toLowerCase();
  const mapped: Record<string, string[]> = {
    fiction: ["%fiction%", "%mystery%", "%literary%", "%CLASSICS%", "%POPULAR_FICTION%"],
    mystery: ["%mystery%", "%POPULAR_FICTION%"],
    history: ["%history%", "%texas%", "%HILL_COUNTRY%", "%MILITARY%"],
    kids: ["%kid%", "%juvenile%", "%KIDS_YA%", "%young adult%"],
    westerns: ["%western%", "%WESTERNS%"],
    classics: ["%classic%", "%literary%", "%CLASSICS%"],
  };
  return mapped[key] ?? [`%${genre}%`];
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
