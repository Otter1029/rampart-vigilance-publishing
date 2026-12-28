// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "@/lib/db";
import { ipHash, unsubscribeToken } from "@/lib/customer-auth";
import { runWithTenant } from "@/lib/tenant-context";

export const dynamic = "force-dynamic";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function page(message: string, token: string, confirm: boolean, store: { name: string; address: string; email: string }): Response {
  const form = confirm
    ? `<form method="post"><input type="hidden" name="token" value="${token.replace(/"/g, "")}" /><button type="submit">Unsubscribe</button></form>`
    : "";
  const footer = [store.address, store.email].filter(Boolean).map((line) => `<p>${escapeHtml(line)}</p>`).join("");
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8" /><title>Newsletter</title></head>
    <body style="font-family:Georgia,serif;background:#F6F2E8;color:#173B2D;padding:24px">
      <h1>${escapeHtml(store.name)}</h1>
      <p>${escapeHtml(message)}</p>
      ${form}
      <footer>${footer}</footer>
    </body></html>`;
  return new Response(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store" } });
}

const UNKNOWN_STORE = { name: "CypressBound", address: "", email: "" };

async function resolve(token: string) {
  const event = await sqlOne<{ store_id: string; email_normalized: string; account_id: string | null }>(
    `select store_id, email_normalized, account_id from app_private.unsubscribe_consent($1)`,
    [token],
  );
  if (event) return event;
  return null;
}

async function storeDetails(storeId: string) {
  const store = await sqlOne<{ display_name: string; address: string; public_email: string | null }>(
    `select display_name, address, public_email from app_private.unsubscribe_store($1::uuid)`,
    [storeId],
  );
  return {
    name: store?.display_name || "this store",
    address: store?.address || "",
    email: store?.public_email || "",
  };
}

export async function GET(request: Request) {
  const token = new URL(request.url).searchParams.get("token") ?? "";
  const event = token ? await resolve(token) : null;
  if (!event || unsubscribeToken(event.store_id, event.email_normalized) !== token) {
    return page("That unsubscribe link is not valid.", "", false, UNKNOWN_STORE);
  }
  const store = await storeDetails(event.store_id);
  return page(`Confirm that you want to stop the ${store.name} newsletter.`, token, true, store);
}

export async function POST(request: Request) {
  const type = request.headers.get("content-type") ?? "";
  let token = "";
  if (type.includes("application/json")) {
    const body = await request.json().catch(() => ({})) as { token?: string };
    token = typeof body.token === "string" ? body.token : "";
  } else {
    const form = await request.formData().catch(() => null);
    token = typeof form?.get("token") === "string" ? String(form.get("token")) : "";
  }
  const event = token ? await resolve(token) : null;
  if (!event || unsubscribeToken(event.store_id, event.email_normalized) !== token) {
    return page("That unsubscribe link is not valid.", "", false, UNKNOWN_STORE);
  }
  await runWithTenant({ userSub: "", storeId: event.store_id, role: null }, async () => {
    if (event.account_id) {
      await sql(`update customer_accounts set newsletter_opt_in = false, updated_at = now() where store_id = $1 and id = $2`, [event.store_id, event.account_id]);
    }
    await sql(
      `insert into customer_email_consent_events (store_id, account_id, email_normalized, action, source, ip_hash, unsubscribe_token)
       values ($1,$2,$3,'OPT_OUT','one_click',$4,$5)`,
      [event.store_id, event.account_id, event.email_normalized, ipHash(request), token],
    );
  });
  const store = await storeDetails(event.store_id);
  return page(`You are unsubscribed from the ${store.name} newsletter.`, "", false, store);
}
