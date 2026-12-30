// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
/** Single place to rename the product. UI copy reads these values. */
export const BRAND = {
  displayName: "CypressBound",
  brandKey: "cypressbound",
  uiSource: "CYPRESSBOUND_UI",
  publicKeyHeader: "x-cypressbound-public-key",
} as const;

export function brandTitle(storeName?: string): string {
  return storeName ? `${BRAND.displayName} · ${storeName}` : BRAND.displayName;
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
