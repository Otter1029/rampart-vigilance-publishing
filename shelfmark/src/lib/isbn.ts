// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.

export function digitsOnly(value: string): string {
  return value.replace(/[^0-9Xx]/g, "").toUpperCase();
}

export function isbn10CheckDigit(nine: string): string {
  let sum = 0;
  for (let i = 0; i < 9; i += 1) sum += Number(nine[i]) * (10 - i);
  const check = (11 - (sum % 11)) % 11;
  return check === 10 ? "X" : String(check);
}

export function isbn13CheckDigit(twelve: string): string {
  let sum = 0;
  for (let i = 0; i < 12; i += 1) sum += Number(twelve[i]) * (i % 2 === 0 ? 1 : 3);
  return String((10 - (sum % 10)) % 10);
}

export function isValidIsbn13(value: string): boolean {
  return /^(978|979)\d{10}$/.test(value) && isbn13CheckDigit(value.slice(0, 12)) === value[12];
}

export function isValidIsbn10(value: string): boolean {
  return /^\d{9}[\dX]$/.test(value) && isbn10CheckDigit(value.slice(0, 9)) === value[9];
}

export function completeIsbnEntry(value: string): { compact: string; kind: "isbn13" | "isbn10" } | null {
  const compact = digitsOnly(value);
  if (isValidIsbn13(compact)) return { compact, kind: "isbn13" };
  if (isValidIsbn10(compact)) return { compact, kind: "isbn10" };
  return null;
}

export function isbn10ToIsbn13(isbn10: string): string | null {
  const clean = digitsOnly(isbn10);
  if (!isValidIsbn10(clean)) return null;
  const body = `978${clean.slice(0, 9)}`;
  return `${body}${isbn13CheckDigit(body)}`;
}

export type NormalizedCode = {
  raw: string;
  kind: "isbn13" | "isbn10" | "upc" | "ean" | "plu" | "sku" | "unknown";
  isbn13: string | null;
  isbn10: string | null;
  upc: string | null;
  lookup: string;
  checkDigitFailed: boolean;
};

export function normalizeScan(rawInput: string): NormalizedCode {
  const raw = rawInput.trim();
  const compact = digitsOnly(raw);
  if (/^\d{4}$/.test(compact) && raw.replace(/\s/g, "") === compact) {
    return { raw, kind: "plu", isbn13: null, isbn10: null, upc: null, lookup: compact, checkDigitFailed: false };
  }
  if (isValidIsbn13(compact)) {
    return { raw, kind: "isbn13", isbn13: compact, isbn10: null, upc: compact, lookup: compact, checkDigitFailed: false };
  }
  if (isValidIsbn10(compact)) {
    const isbn13 = isbn10ToIsbn13(compact);
    return { raw, kind: "isbn10", isbn13, isbn10: compact, upc: isbn13, lookup: isbn13 ?? compact, checkDigitFailed: false };
  }
  if (/^(978|979)\d{10}$/.test(compact) || /^\d{9}[\dX]$/.test(compact)) {
    return { raw, kind: "unknown", isbn13: null, isbn10: null, upc: null, lookup: compact, checkDigitFailed: true };
  }
  if (/^\d{12}$/.test(compact)) {
    return { raw, kind: "upc", isbn13: null, isbn10: null, upc: compact, lookup: compact, checkDigitFailed: false };
  }
  if (/^\d{13}$/.test(compact)) {
    return { raw, kind: "ean", isbn13: null, isbn10: null, upc: compact, lookup: compact, checkDigitFailed: false };
  }
  if (/^[A-Za-z0-9][A-Za-z0-9._-]{1,40}$/.test(raw)) {
    return { raw, kind: "sku", isbn13: null, isbn10: null, upc: null, lookup: raw.toUpperCase(), checkDigitFailed: false };
  }
  return { raw, kind: "unknown", isbn13: null, isbn10: null, upc: null, lookup: raw, checkDigitFailed: false };
}

export function publicationYear(value: string | undefined | null): number | null {
  if (!value) return null;
  const match = value.match(/(1[4-9]\d{2}|20\d{2}|2100)/);
  if (!match) return null;
  const year = Number(match[1]);
  return year >= 1400 && year <= 2100 ? year : null;
}

export function mapBinding(format: string | undefined | null): string | null {
  if (!format) return null;
  const value = format.toLowerCase();
  if (value.includes("hard")) return "hardcover";
  if (value.includes("mass")) return "mass_market_paperback";
  if (value.includes("board")) return "board_book";
  if (value.includes("spiral")) return "spiral";
  if (value.includes("box")) return "boxed_set";
  if (value.includes("paper") || value.includes("paperback") || value.includes("soft")) return "paperback";
  return "other";
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
