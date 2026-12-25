// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.

export function dollarsToCents(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || value === "") return null;
  const amount = typeof value === "number" ? value : Number(String(value).replace(/[^0-9.-]/g, ""));
  if (!Number.isFinite(amount)) return null;
  return Math.round(amount * 100);
}

export function centsToDollars(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return "";
  return (cents / 100).toFixed(2);
}

export function formatMoney(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return "—";
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
}

function neutralizeFormula(value: string | number | null | undefined): string {
  if (typeof value === "number") return String(value);
  const text = value === null || value === undefined ? "" : String(value);
  if (/^-?\d+(\.\d+)?$/.test(text)) return text;
  if (/^\s*[=+\-@\t\r]/.test(text)) return `'${text}`;
  return text;
}

export function csvEscape(value: string | number | null | undefined): string {
  const text = neutralizeFormula(value);
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function toCsv(headers: string[], rows: Array<Array<string | number | null | undefined>>): string {
  return [headers.map(csvEscape).join(","), ...rows.map((row) => row.map(csvEscape).join(","))].join("\n") + "\n";
}

export function tsvEscape(value: string | number | null | undefined): string {
  const text = neutralizeFormula(value);
  return text.replace(/\t/g, " ").replace(/\r?\n/g, " ");
}

export function toTsv(headers: string[], rows: Array<Array<string | number | null | undefined>>): string {
  return [headers.map(tsvEscape).join("\t"), ...rows.map((row) => row.map(tsvEscape).join("\t"))].join("\n") + "\n";
}

export function taxHeader(taxName: string, taxRateBps: number): string {
  const pct = taxRateBps / 100;
  const label = Number.isInteger(pct) ? String(pct) : pct.toFixed(2).replace(/0$/, "").replace(/\.$/, "");
  return `Tax - ${taxName || "Sales Tax"} (${label}%)`;
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
