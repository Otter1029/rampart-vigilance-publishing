// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.

const SECRET_PATTERNS: Array<{ test: RegExp; label: string }> = [
  { test: /\bsq0[a-z0-9_-]*/i, label: "a Square key" },
  { test: /\bBearer\s+\S+/i, label: "a sign-in token" },
  { test: /\bcb_pub_[a-z0-9_-]*/i, label: "a storefront public key" },
];

function digitsOnly(value: string): string {
  return value.replace(/\D/g, "");
}

function looksLikeCardNumber(value: string): boolean {
  const compact = value.replace(/[\s-]/g, "");
  if (/(?:\d[ -]*?){16}/.test(value) && /\d{16}/.test(compact)) return true;
  const digits = digitsOnly(value);
  return digits.length >= 16 && /(?:\d[^\d]*){16}/.test(value);
}

export function supportSecretWarning(summary: string, description: string): string {
  const text = `${summary}\n${description}`;
  const hits: string[] = [];
  for (const pattern of SECRET_PATTERNS) {
    if (pattern.test.test(text)) hits.push(pattern.label);
  }
  if (looksLikeCardNumber(text)) hits.push("a 16-digit payment card number");
  if (!hits.length) return "";
  const unique = [...new Set(hits)];
  return `This looks like it may contain ${unique.join(" or ")}. Please remove secrets and card numbers before sending. You can still submit if this is a false alarm.`;
}
