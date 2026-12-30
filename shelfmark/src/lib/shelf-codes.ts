// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
export const FLOOR_SECTIONS = [
  ["TEX", "Texas / Hill Country"],
  ["MIL", "Military / History"],
  ["FIC", "General Fiction"],
  ["MYS", "Mystery / Thriller"],
  ["SFF", "Sci-Fi / Fantasy"],
  ["WST", "Westerns"],
  ["NFB", "Non-Fiction / Biography"],
  ["KYA", "Kids / YA"],
  ["REL", "Religion / Inspiration"],
  ["RAR", "Rare / Collectible Case"],
  ["FRT", "Front Table / New Releases"],
  ["COF", "Coffee & Convenience Retail"],
] as const;

export const HOLD_BINS = ["INTAKE-01", "ONL-HOLD-01", "SPEC-ORD-01", "BACK-01"] as const;

export function shelfCodesForSection(section: string): string[] {
  return ["A", "B", "C"].map((tier) => `${section}-01-${tier}`);
}

export function nextShelfCode(code: string): string {
  const match = /^([A-Z]+)-(\d+)-([A-Z])$/.exec(code);
  if (!match) return code;
  const tier = match[3];
  if (tier >= "Z") return code;
  return `${match[1]}-${match[2]}-${String.fromCharCode(tier.charCodeAt(0) + 1)}`;
}

export const TENANT_ONE_SHELF_CODES = [
  ...FLOOR_SECTIONS.flatMap(([section]) => shelfCodesForSection(section)),
  ...HOLD_BINS,
];
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
