// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "./db";
import { staffEmailDeliveryEnabled } from "./staff-origin";

const BRAND = "CypressBound";

export type StaffMailStore = {
  name: string;
  address: string;
};

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function staffMailFrom(): string {
  return process.env.STAFF_MAIL_FROM?.trim() || "CypressBound <noreply@cypressbound.com>";
}

export async function staffMailStore(storeId: string | null | undefined, userSub?: string | null): Promise<StaffMailStore> {
  if (storeId) {
    const row = await sqlOne<{ display_name: string; address: string }>(
      `select display_name, address from stores where id = $1`,
      [storeId],
    );
    if (row) return { name: row.display_name, address: row.address };
  }
  if (userSub) {
    const row = await sqlOne<{ display_name: string; address: string }>(
      `select s.display_name, s.address
         from store_memberships m
         join stores s on s.id = m.store_id
        where m.user_sub = $1
          and coalesce(m.access_status, 'ACTIVE') = 'ACTIVE'
        order by s.is_flagship desc, s.display_name
        limit 1`,
      [userSub],
    );
    if (row) return { name: row.display_name, address: row.address };
  }
  return { name: BRAND, address: "" };
}

export function staffMailHtml(input: {
  heading: string;
  intro: string;
  actionLabel: string;
  actionUrl: string;
  storeName: string;
  storeAddress: string;
}): string {
  const footer = [input.storeName, input.storeAddress].filter(Boolean).map(escapeHtml).join("<br>");
  return `<!doctype html>
<html><body style="margin:0;background:#F6F2E8;color:#18221D;font-family:Georgia,serif;">
  <div style="max-width:560px;margin:24px auto;background:#fffdf8;border:1px solid #e2d8c8;padding:24px;">
    <p style="margin:0 0 8px;color:#173B2D;font-weight:700;">${BRAND}</p>
    <h1 style="margin:0 0 12px;color:#173B2D;font-size:22px;">${escapeHtml(input.heading)}</h1>
    <p>${escapeHtml(input.intro)}</p>
    <p><a href="${escapeHtml(input.actionUrl)}" style="display:inline-block;background:#173B2D;color:#F6F2E8;padding:10px 16px;text-decoration:none;">${escapeHtml(input.actionLabel)}</a></p>
    <p style="color:#6d6458;font-size:13px;">This link works once and then expires. If you did not ask for it, you can ignore this email.</p>
    <p style="color:#6d6458;font-size:13px;">${footer}</p>
  </div>
</body></html>`;
}

export async function sendStaffMail(input: {
  to: string;
  subject: string;
  text: string;
  html: string;
  storeId?: string | null;
}): Promise<void> {
  await sql(
    `select app_private.staff_enqueue_mail($1::uuid, $2, $3, $4)`,
    [input.storeId ?? null, input.to, input.subject, input.text],
  );
  if (!staffEmailDeliveryEnabled()) return;
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      authorization: `Bearer ${process.env.RESEND_API_KEY?.trim()}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      from: staffMailFrom(),
      to: [input.to],
      subject: input.subject,
      text: input.text,
      html: input.html,
    }),
  });
  if (!response.ok) {
    throw Object.assign(new Error("The store email sender did not accept this message."), { status: 502 });
  }
}
