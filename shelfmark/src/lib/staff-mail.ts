// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql } from "./db";

const BRAND = "CypressBound";
const STORE = "The Printed Page";
const ADDRESS = "610 Highway 39, Unit B, Ingram, TX 78025";

export function staffMailHtml(input: { heading: string; intro: string; actionLabel: string; actionUrl: string }): string {
  return `<!doctype html>
<html><body style="margin:0;background:#F6F2E8;color:#18221D;font-family:Georgia,serif;">
  <div style="max-width:560px;margin:24px auto;background:#fffdf8;border:1px solid #e2d8c8;padding:24px;">
    <p style="margin:0 0 8px;color:#173B2D;font-weight:700;">${BRAND}</p>
    <h1 style="margin:0 0 12px;color:#173B2D;font-size:22px;">${input.heading}</h1>
    <p>${input.intro}</p>
    <p><a href="${input.actionUrl}" style="display:inline-block;background:#173B2D;color:#F6F2E8;padding:10px 16px;text-decoration:none;">${input.actionLabel}</a></p>
    <p style="color:#6d6458;font-size:13px;">This link works once and then expires. If you did not ask for it, you can ignore this email.</p>
    <p style="color:#6d6458;font-size:13px;">${STORE}<br>${ADDRESS}</p>
  </div>
</body></html>`;
}

export async function sendStaffMail(input: {
  to: string;
  subject: string;
  text: string;
  html: string;
}): Promise<void> {
  await sql(
    `insert into staff_mail_outbox (to_email, subject, body_text) values ($1,$2,$3)`,
    [input.to, input.subject, input.text],
  );
  const resend = process.env.RESEND_API_KEY?.trim() ?? "";
  if (!resend) {
    console.info(`staff mail local log to=${input.to} subject=${input.subject}`);
    return;
  }
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      authorization: `Bearer ${resend}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      from: "CypressBound <beth.t@example.com>",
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
