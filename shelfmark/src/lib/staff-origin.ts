// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
export const STAFF_LINK_ORIGINS = [
  "https://cypressbound.apps.grok.bot",
  "https://cypressbound.com",
  "https://www.cypressbound.com",
] as const;

export function staffLinkOrigin(): string {
  const configured = (process.env.CYPRESSBOUND_PUBLIC_ORIGIN ?? "").trim().replace(/\/$/, "");
  if ((STAFF_LINK_ORIGINS as readonly string[]).includes(configured)) return configured;
  return "https://cypressbound.apps.grok.bot";
}

export function staffEmailDeliveryEnabled(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim());
}
