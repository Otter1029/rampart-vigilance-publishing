// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { channelRows, type CatalogExportRow } from "./exports";
import { csvEscape, tsvEscape } from "./money";

export type ExportKind = "square" | "amazon" | "ebay" | "abebooks";

export type ExportIssue = {
  sku: string;
  title: string;
  reason: string;
};

export function formulaSafe(value: string): boolean {
  const escaped = csvEscape(value);
  return escaped === value || escaped.startsWith("'") || escaped.startsWith('"');
}

export function validateExportRows(kind: ExportKind, items: CatalogExportRow[]): {
  included: number;
  excluded: ExportIssue[];
} {
  const excluded: ExportIssue[] = [];
  if (kind === "square") {
    const included = items.filter((item) => item.qty_on_hand > 0 && !item.archived_at && !item.is_sample);
    for (const item of items) {
      if (item.is_sample) excluded.push({ sku: item.sku, title: item.title, reason: "Sample rows stay out of Square." });
      else if (item.archived_at) excluded.push({ sku: item.sku, title: item.title, reason: "Archived items are omitted." });
      else if (item.qty_on_hand <= 0) excluded.push({ sku: item.sku, title: item.title, reason: "Out of stock." });
    }
    return { included: included.length, excluded };
  }

  const channel = kind === "amazon" ? "AMZ" : kind === "ebay" ? "EBY" : "ABE";
  const kept = new Set(channelRows(items, channel).map((item) => item.sku));
  for (const item of items) {
    if (kept.has(item.sku)) {
      if (kind === "ebay" && !(item.image_urls ?? []).some((url) => url.startsWith("https://")) && !item.cover_url?.startsWith("https://") && item.online_status !== "DELIST_REQUIRED" && item.online_status !== "SOLD_ONLINE") {
        excluded.push({ sku: item.sku, title: item.title, reason: "eBay needs an https item photo URL." });
      }
      continue;
    }
    if (item.is_sample) excluded.push({ sku: item.sku, title: item.title, reason: "Sample rows stay out of marketplace files." });
    else if (!item.online_eligible) excluded.push({ sku: item.sku, title: item.title, reason: "Not marked online eligible." });
    else if ((item.online_channels ?? []).length !== 1) excluded.push({ sku: item.sku, title: item.title, reason: "Single-channel routing lock failed." });
    else if ((item.online_channels ?? [])[0] !== channel) excluded.push({ sku: item.sku, title: item.title, reason: `Routed to ${(item.online_channels ?? [])[0] || "another channel"}.` });
    else if ((item.estimated_online_net_cents ?? 0) < Math.max(800, item.online_net_floor_cents ?? 800)) {
      excluded.push({ sku: item.sku, title: item.title, reason: "Below the $8.00 net floor." });
    } else if (item.online_list_price_cents == null) {
      excluded.push({ sku: item.sku, title: item.title, reason: "Missing online list price." });
    } else {
      excluded.push({ sku: item.sku, title: item.title, reason: "Not ready for this marketplace file." });
    }
  }
  const included = kind === "ebay"
    ? channelRows(items, "EBY").filter((item) => (item.image_urls ?? []).some((url) => url.startsWith("https://")) || item.cover_url?.startsWith("https://") || item.online_status === "DELIST_REQUIRED" || item.online_status === "SOLD_ONLINE").length
    : channelRows(items, channel).length;
  return { included, excluded };
}

function splitExportLine(line: string): string[] {
  if (line.includes("\t")) return line.split("\t");
  const cells: string[] = [];
  let current = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (quoted) {
      if (char === '"' && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        current += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === "," || char === "\t") {
      cells.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  cells.push(current);
  return cells;
}

export function exportedCellsAreSafe(csv: string): boolean {
  return csv.split(/\r?\n/).every((line) => {
    if (!line) return true;
    return splitExportLine(line).every((cell) => {
      if (/^-?\d+(\.\d+)?$/.test(cell)) return true;
      if (/^[=+\-@\t\r]/.test(cell)) return false;
      return csvEscape(cell) === cell || tsvEscape(cell) === cell || cell.startsWith("'");
    });
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
