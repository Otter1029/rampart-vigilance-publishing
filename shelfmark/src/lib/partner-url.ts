// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.

function bad(message: string): never {
  throw Object.assign(new Error(message), { status: 400 });
}

export function partnerUrlError(value: unknown, host: "bookshop.org" | "libro.fm"): string {
  if (value === null || value === undefined) return "";
  if (typeof value !== "string") return "Enter a full https link, or leave the field empty.";
  const raw = value.trim();
  if (!raw) return "";
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return "Enter a full https link, or leave the field empty.";
  }
  if (parsed.protocol !== "https:") return "Partner links must start with https.";
  const hostname = parsed.hostname.toLowerCase();
  if (hostname !== host && hostname !== `www.${host}`) {
    return host === "bookshop.org" ? "Use a Bookshop.org shop link." : "Use a Libro.fm audiobook link.";
  }
  if (parsed.username || parsed.password) return "Partner links cannot include a sign-in name.";
  return "";
}

export function normalizePartnerUrl(value: unknown, host: "bookshop.org" | "libro.fm"): string | null {
  const error = partnerUrlError(value, host);
  if (error) bad(error);
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") return null;
  const raw = value.trim();
  if (!raw) return null;
  return new URL(raw).toString();
}
