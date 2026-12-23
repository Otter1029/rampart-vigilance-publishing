// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { isbn10ToIsbn13, isValidIsbn10, isValidIsbn13 } from "./isbn";

export type FloorCodeType = "ISBN_13" | "ISBN_10" | "UPC_A" | "EAN_13" | "PLU" | "UNBARCODED";

export type FloorScan = {
  raw_barcode: string;
  normalized_isbn13: string | null;
  code_type: FloorCodeType;
  rejected: boolean;
  reason: string | null;
  nonIsbnUpc: boolean;
};

const COOLDOWN_MS = 800;

export function stripBooklandAddon(raw: string): string {
  const compact = raw.replace(/[^0-9Xx]/g, "").toUpperCase();
  if (/^5\d{4}$/.test(compact)) return "";
  if ((compact.startsWith("978") || compact.startsWith("979")) && (compact.length === 18 || compact.length === 15)) {
    return compact.slice(0, 13);
  }
  return compact;
}

export function normalizeFloorScan(rawInput: string): FloorScan {
  const raw = rawInput.trim();
  if (raw.toUpperCase() === "UNBARCODED") {
    return { raw_barcode: "UNBARCODED", normalized_isbn13: null, code_type: "UNBARCODED", rejected: false, reason: null, nonIsbnUpc: false };
  }
  const compact = stripBooklandAddon(raw);
  if (/^4[1-4]\d{2}$/.test(compact)) {
    return { raw_barcode: raw, normalized_isbn13: null, code_type: "PLU", rejected: false, reason: null, nonIsbnUpc: false };
  }
  if (!compact || compact.length < 8 || compact.length > 18) {
    return { raw_barcode: raw, normalized_isbn13: null, code_type: "EAN_13", rejected: true, reason: "Barcode length is outside 8 to 18 characters.", nonIsbnUpc: false };
  }
  if (isValidIsbn13(compact)) {
    return { raw_barcode: raw, normalized_isbn13: compact, code_type: "ISBN_13", rejected: false, reason: null, nonIsbnUpc: false };
  }
  if (isValidIsbn10(compact)) {
    return { raw_barcode: raw, normalized_isbn13: isbn10ToIsbn13(compact), code_type: "ISBN_10", rejected: false, reason: null, nonIsbnUpc: false };
  }
  if (/^\d{12}$/.test(compact) && upcCheckDigit(compact)) {
    return { raw_barcode: raw, normalized_isbn13: null, code_type: "UPC_A", rejected: false, reason: null, nonIsbnUpc: true };
  }
  if (/^\d{13}$/.test(compact) && eanCheckDigit(compact)) {
    return { raw_barcode: raw, normalized_isbn13: null, code_type: "EAN_13", rejected: false, reason: null, nonIsbnUpc: !compact.startsWith("978") && !compact.startsWith("979") };
  }
  return { raw_barcode: raw, normalized_isbn13: null, code_type: "EAN_13", rejected: true, reason: "Check digit failed.", nonIsbnUpc: false };
}

function upcCheckDigit(value: string): boolean {
  let sum = 0;
  for (let i = 0; i < 11; i += 1) sum += Number(value[i]) * (i % 2 === 0 ? 3 : 1);
  return String((10 - (sum % 10)) % 10) === value[11];
}

function eanCheckDigit(value: string): boolean {
  let sum = 0;
  for (let i = 0; i < 12; i += 1) sum += Number(value[i]) * (i % 2 === 0 ? 1 : 3);
  return String((10 - (sum % 10)) % 10) === value[12];
}

export function scanDedupeKey(scan: Pick<FloorScan, "normalized_isbn13" | "raw_barcode">): string {
  return scan.normalized_isbn13 || scan.raw_barcode;
}

export function withinCooldown(previousAt: number | null, now: number, cooldownMs = COOLDOWN_MS): boolean {
  return previousAt !== null && now - previousAt < cooldownMs;
}

export const SCAN_COOLDOWN_MS = COOLDOWN_MS;
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
