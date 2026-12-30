// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { listingCopy } from "./buyback";
import { centsToDollars, taxHeader, toCsv, toTsv } from "./money";

export type CatalogExportRow = {
  sku: string;
  title: string;
  subtitle?: string | null;
  author: string | null;
  isbn_13: string | null;
  isbn_10?: string | null;
  upc: string | null;
  item_type: string;
  condition_grade: string | null;
  retail_price_cents: number | null;
  cost_cents: number | null;
  qty_on_hand: number;
  reorder_point: number | null;
  notes: string | null;
  condition_notes: string | null;
  publisher: string | null;
  publication_year: number | null;
  binding: string | null;
  online_eligible: boolean;
  online_channels?: string[] | null;
  online_status?: string | null;
  online_sku?: string | null;
  online_list_price_cents?: number | null;
  estimated_online_net_cents?: number | null;
  online_net_floor_cents?: number | null;
  cover_url?: string | null;
  image_urls?: string[] | null;
  buyer_condition_note?: string | null;
  archived_at: string | null;
  track_inventory_in_square: boolean;
  price_variable: boolean;
  square_item_id: string | null;
  square_variation_id?: string | null;
  is_sample?: boolean;
};

export function squareHeaders(locationName: string, taxName = "Sales Tax", taxRateBps = 825): string[] {
  return [
    "Token",
    "Item Name",
    "Variation Name",
    "SKU",
    "Description",
    "Categories",
    "Reporting Category",
    "SEO Title",
    "SEO Description",
    "Permalink",
    "GTIN",
    "Square Online Item Visibility",
    "Item Type",
    "Weight (lb)",
    "Social Media Link Title",
    "Social Media Link Description",
    "Shipping Enabled",
    "Self-serve Ordering Enabled",
    "Delivery Enabled",
    "Pickup Enabled",
    "Price",
    "Online Sale Price",
    "Archived",
    "Sellable",
    "Contains Alcohol",
    "Stockable",
    "Skip Detail Screen in POS",
    "Option Name 1",
    "Option Value 1",
    "Default Unit Cost",
    "Default Vendor Name",
    "Default Vendor Code",
    `Enabled ${locationName}`,
    `Current Quantity ${locationName}`,
    `New Quantity ${locationName}`,
    `Stock Alert Enabled ${locationName}`,
    `Stock Alert Count ${locationName}`,
    `Price ${locationName}`,
    taxHeader(taxName, taxRateBps),
  ];
}

function categoryFor(itemType: string): string {
  switch (itemType) {
    case "book_used":
      return "Used Books";
    case "book_new":
      return "New Books";
    case "coffee_beverage":
      return "Coffee Bar";
    case "pastry_bakery":
      return "Bakery";
    case "convenience_packaged":
      return "Convenience";
    case "merch_gift":
      return "Gifts";
    default:
      return "Back of House";
  }
}

export function squareCsv(
  locationName: string,
  items: CatalogExportRow[],
  taxName = "Sales Tax",
  taxRateBps = 825,
): string {
  const headers = squareHeaders(locationName, taxName, taxRateBps);
  const rows = items
    .filter((item) => item.qty_on_hand > 0 && !item.archived_at && !item.is_sample)
    .map((item) => {
      const name = item.author ? `${item.title} - ${item.author}` : item.title;
      const sellable = item.item_type === "supply_back_of_house" ? "N" : "Y";
      const stockable = item.track_inventory_in_square ? "Y" : "N";
      return [
        item.square_variation_id ?? "",
        name,
        "",
        item.sku,
        item.condition_notes ?? item.notes ?? "",
        categoryFor(item.item_type),
        categoryFor(item.item_type),
        "",
        "",
        "",
        item.isbn_13 ?? item.upc ?? "",
        "",
        item.item_type === "coffee_beverage" ? "Prepared food and beverage" : "Physical good",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        item.price_variable ? "" : centsToDollars(item.retail_price_cents),
        "",
        "N",
        sellable,
        "",
        stockable,
        "",
        "",
        "",
        centsToDollars(item.cost_cents),
        "",
        "",
        "Y",
        "",
        String(item.qty_on_hand),
        item.reorder_point === null ? "N" : "Y",
        item.reorder_point === null ? "" : String(item.reorder_point),
        "",
        "Y",
      ];
    });
  return toCsv(headers, rows);
}

const CHANNEL_SKU: Record<string, RegExp> = {
  AMZ: /^TPP-AMZ-[0-9]{6}-[0-9]{4}$/,
  EBY: /^TPP-EBY-[0-9]{6}-[0-9]{4}$/,
  ABE: /^TPP-ABE-[0-9]{6}-[0-9]{4}$/,
};

export function channelRows(items: CatalogExportRow[], channel: "AMZ" | "EBY" | "ABE"): CatalogExportRow[] {
  return items.filter((item) => {
    if (item.is_sample || item.archived_at || !item.online_eligible) return false;
    if (item.condition_grade === "REJECT_DONATE") return false;
    const channels = item.online_channels ?? [];
    if (channels.length !== 1 || channels[0] !== channel) return false;
    if (!item.online_sku || !CHANNEL_SKU[channel].test(item.online_sku)) return false;
    const status = item.online_status ?? "";
    if (status !== "APPROVED_FOR_UPLOAD" && status !== "DRAFT_READY" && status !== "DELIST_REQUIRED" && status !== "SOLD_ONLINE") {
      return false;
    }
    if (status === "DELIST_REQUIRED" || status === "SOLD_ONLINE") return true;
    if (item.qty_on_hand <= 0) return false;
    const floor = Math.max(800, item.online_net_floor_cents ?? 800);
    if ((item.estimated_online_net_cents ?? 0) < floor) return false;
    if (item.online_list_price_cents === null || item.online_list_price_cents === undefined) return false;
    return true;
  });
}

function listingImages(item: CatalogExportRow): string[] {
  const urls = (item.image_urls ?? []).filter((url) => url.startsWith("https://"));
  if (urls.length) return urls.slice(0, 12);
  if (item.cover_url?.startsWith("https://")) return [item.cover_url];
  return [];
}

function amazonCondition(grade: string | null): string {
  switch (grade) {
    case "NEW":
      return "11";
    case "LN":
      return "1";
    case "VG":
      return "2";
    case "G":
      return "3";
    case "A":
      return "4";
    default:
      return "";
  }
}

function amazonBinding(binding: string | null): string {
  switch (binding) {
    case "hardcover":
      return "hardcover";
    case "paperback":
      return "paperback";
    case "mass_market_paperback":
      return "mass_market";
    case "board_book":
      return "board_book";
    case "spiral":
      return "spiral_bound";
    default:
      return binding ?? "";
  }
}

function delist(item: CatalogExportRow): boolean {
  return item.online_status === "DELIST_REQUIRED" || item.online_status === "SOLD_ONLINE" || item.qty_on_hand <= 0;
}

export const AMAZON_HEADERS = [
  "sku",
  "product-id",
  "product-id-type",
  "price",
  "quantity",
  "item-condition",
  "add-delete",
  "item-note",
  "author",
  "title",
  "publisher",
  "pub-date",
  "binding",
  "main-image-url",
];

export function amazonCsv(items: CatalogExportRow[]): string {
  const rows = channelRows(items, "AMZ").map((item) => {
    const images = listingImages(item);
    const gone = delist(item);
    return [
      item.online_sku ?? "",
      item.isbn_13 ?? item.isbn_10 ?? "",
      item.isbn_13 || item.isbn_10 ? "2" : "",
      centsToDollars(item.online_list_price_cents),
      gone ? 0 : item.qty_on_hand,
      item.item_type === "book_used" ? amazonCondition(item.condition_grade) : "11",
      gone ? "d" : "a",
      (item.buyer_condition_note || item.condition_notes || listingCopy(item)).slice(0, 2000),
      item.author ?? "",
      item.subtitle ? `${item.title}: ${item.subtitle}` : item.title,
      item.publisher ?? "",
      item.publication_year ? `${item.publication_year}-01-01` : "",
      amazonBinding(item.binding ?? null),
      images[0] ?? "",
    ];
  });
  return toTsv(AMAZON_HEADERS, rows);
}

function ebayCondition(grade: string | null, itemType: string): string {
  if (itemType !== "book_used" || grade === "NEW") return "1000";
  switch (grade) {
    case "LN":
      return "2750";
    case "VG":
      return "4000";
    case "G":
      return "5000";
    case "A":
      return "6000";
    default:
      return "";
  }
}

export const EBAY_HEADERS = [
  "Action",
  "Custom label (SKU)",
  "Category ID",
  "Title",
  "P:ISBN",
  "Start price",
  "Quantity",
  "Item photo URL",
  "Condition ID",
  "ConditionDescription",
  "Description",
  "Format",
  "Duration",
  "Location",
];

export function storeExportLocation(input: { city?: string | null; region?: string | null; address?: string | null }): string {
  const city = input.city?.trim() ?? "";
  const region = input.region?.trim() ?? "";
  if (city && region) return `${city}, ${region}`;
  if (city) return city;
  if (region) return region;
  return input.address?.trim() || "";
}

export function ebayCsv(items: CatalogExportRow[], location = ""): string {
  const rows = channelRows(items, "EBY")
    .filter((item) => listingImages(item).length > 0 || delist(item))
    .map((item) => {
      const gone = delist(item);
      const title = (item.author ? `${item.title} by ${item.author}` : item.title).slice(0, 80);
      return [
        gone ? "End" : "Add",
        item.online_sku ?? "",
        "261186",
        title,
        item.isbn_13 ?? item.isbn_10 ?? "",
        centsToDollars(item.online_list_price_cents),
        gone ? 0 : item.qty_on_hand,
        listingImages(item).join("|"),
        ebayCondition(item.condition_grade, item.item_type),
        item.buyer_condition_note || item.condition_notes || "",
        listingCopy(item),
        "FixedPrice",
        "GTC",
        location,
      ];
    });
  return toCsv(EBAY_HEADERS, rows);
}

function abeAuthor(author: string | null): string {
  if (!author) return "";
  if (author.includes(",")) return author;
  const parts = author.trim().split(/\s+/);
  if (parts.length < 2) return author;
  return `${parts[parts.length - 1]}, ${parts.slice(0, -1).join(" ")}`;
}

function abeBinding(binding: string | null): string {
  if (binding === "hardcover") return "Hardcover";
  if (binding === "paperback" || binding === "mass_market_paperback") return "Paperback";
  return "No binding";
}

function abeCondition(grade: string | null, itemType: string): string {
  if (itemType !== "book_used" || grade === "NEW") return "New";
  switch (grade) {
    case "LN":
      return "Fine / Near Fine";
    case "VG":
      return "Very Good";
    case "G":
      return "Good";
    case "A":
      return "Fair";
    default:
      return "";
  }
}

export const ABEBOOKS_HEADERS = [
  "listingid",
  "title",
  "author",
  "price",
  "quantity",
  "description",
  "bindingtext",
  "bookcondition",
  "publishername",
  "yearpublished",
  "isbn",
];

export function abebooksCsv(items: CatalogExportRow[]): string {
  const rows = channelRows(items, "ABE").map((item) => {
    const gone = delist(item);
    return [
      item.online_sku ?? "",
      item.subtitle ? `${item.title}: ${item.subtitle}` : item.title,
      abeAuthor(item.author),
      centsToDollars(item.online_list_price_cents),
      gone ? 0 : item.qty_on_hand,
      item.buyer_condition_note || item.condition_notes || listingCopy(item),
      abeBinding(item.binding ?? null),
      abeCondition(item.condition_grade, item.item_type),
      item.publisher ?? "",
      item.publication_year ?? "",
      item.isbn_13 ?? item.isbn_10 ?? "",
    ];
  });
  return toTsv(ABEBOOKS_HEADERS, rows);
}

export function ingramCsv(
  poNumber: string,
  shipTo: string,
  channel: string,
  lines: Array<{
    isbn_13: string | null;
    qty_ordered: number;
    discount_code: string | null;
    backorder_action: string;
    returnable_flag: boolean;
    unit_list_cents: number | null;
    est_wholesale_cents: number | null;
    request_id: string | null;
  }>,
): string {
  const headers = [
    "ISBN-13",
    "Qty",
    "PO_Number",
    "Ship_To_Account",
    "Discount_Code",
    "Backorder_Action",
    "Returnable_Flag",
    "Unit_List_Cents",
    "Est_Wholesale_Cents",
    "Distributor_Channel",
    "Special_Order_Ref",
  ];
  const rows = lines.map((line) => [
    line.isbn_13 ?? "",
    line.qty_ordered,
    poNumber,
    shipTo,
    line.discount_code ?? "REG",
    line.backorder_action,
    line.returnable_flag ? "Y" : "N",
    line.unit_list_cents ?? "",
    line.est_wholesale_cents ?? "",
    channel,
    line.request_id ?? "",
  ]);
  return toCsv(headers, rows);
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
