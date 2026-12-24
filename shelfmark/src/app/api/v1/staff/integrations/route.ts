// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { canApprove } from "@/lib/auth";
import { sqlOne } from "@/lib/db";
import { countOpenQuarantine } from "@/lib/webhook-quarantine";
import { embedOrigin } from "@/lib/embed-origin";
import { json } from "@/lib/http";
import { loadSquareConfig } from "@/lib/square";
import { withStaffStore } from "@/lib/staff-store";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
    return withStaffStore(request, false, async (session) => {
    if (!canApprove(session.role)) return json({ error: "Only an owner or manager can view live cutover health." }, 403);

    const square = await loadSquareConfig(session.storeId);
    const store = await sqlOne<{ square_location_id: string | null; tax_rate_bps: number; square_tax_name: string }>(
      `select square_location_id, tax_rate_bps, square_tax_name from stores where id = $1`,
      [session.storeId],
    );
    const tax = await sqlOne<{ n: string }>(
      `select count(*)::text as n from square_tax_mappings where store_id = $1 and square_tax_id is not null`,
      [session.storeId],
    );
    const openQuarantine = await countOpenQuarantine(session.storeId);
    const provider = await sqlOne<{ mode: string }>(
      `select mode from store_payment_providers where store_id = $1 and provider = 'SQUARE'`,
      [session.storeId],
    );
    const environment = provider?.mode === "LIVE" && (square.environment || "").toLowerCase() === "production" ? "PRODUCTION" : "SANDBOX";
    const locationMapped = Boolean(store?.square_location_id || square.locationId);
    const taxMapped = Number(tax?.n ?? 0) > 0;
    const tokenPresent = Boolean(square.accessToken);
    const webhookPresent = Boolean(square.webhookKey);
    const googleConfigured = Boolean(square.googleBooksKey);
    const squareReady = tokenPresent && locationMapped && taxMapped && webhookPresent;
    const origin = embedOrigin(request);

    return json({
      store: {
        name: session.displayName,
        address: session.address,
      },
      square: {
        environment,
        token_present: tokenPresent,
        webhook_key_present: webhookPresent,
        location_id: store?.square_location_id || square.locationId,
        location_mapped: locationMapped,
        tax_name: store?.square_tax_name || "Sales Tax",
        tax_rate_bps: store?.tax_rate_bps ?? 825,
        tax_mapped: taxMapped,
        webhook_url: `${origin}/api/webhooks/square`,
        health: squareReady ? "READY" : tokenPresent || locationMapped ? "NEEDS_MAPPING" : "CSV_FIRST",
      },
      google_books: {
        key_present: googleConfigured,
        status: googleConfigured ? "KEY_CONFIGURED" : "OPEN_LIBRARY_FALLBACK",
        note: googleConfigured
          ? "Google Books is available as an optional lookup after Open Library."
          : "No Google Books key is set. Lookups stay on the $0 Open Library fallback.",
      },
      quarantine_open: openQuarantine,
    });
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
