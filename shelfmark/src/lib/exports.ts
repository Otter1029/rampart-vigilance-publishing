// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { conditionLabel, listingCopy } from "./buyback";
import { centsToDollars, toCsv } from "./money";

export type CatalogExportRow = {
  sku: string;
  title: string;
  author: string | null;
  isbn_13: string | null;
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
  archived_at: string | null;
  track_inventory_in_square: boolean;
  price_variable: boolean;
  square_item_id: string | null;
};

export function squareHeaders(locationName: string): string[] {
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
    "Tax - Sales Tax (8.25%)",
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

export function squareCsv(locationName: string, items: CatalogExportRow[]): string {
  const headers = squareHeaders(locationName);
  const rows = items
    .filter((item) => item.qty_on_hand > 0 && !item.archived_at)
    .map((item) => {
      const name = item.author ? `${item.title} - ${item.author}` : item.title;
      const sellable = item.item_type === "supply_back_of_house" ? "N" : "Y";
      const stockable = item.track_inventory_in_square ? "Y" : "N";
      return [
        item.square_item_id ?? "",
        name,
        "",
        item.sku,
        item.notes ?? item.condition_notes ?? "",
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

function onlineRows(items: CatalogExportRow[]): CatalogExportRow[] {
  return items.filter((item) => item.online_eligible && item.qty_on_hand > 0 && !item.archived_at);
}

export function amazonCsv(items: CatalogExportRow[]): string {
  const headers = ["sku", "product-id", "product-id-type", "item-name", "item-description", "price", "quantity", "item-condition", "condition-note"];
  const rows = onlineRows(items).map((item) => [
    item.sku,
    item.isbn_13 ?? item.upc ?? "",
    item.isbn_13 ? "ISBN" : "UPC",
    item.author ? `${item.title} - ${item.author}` : item.title,
    listingCopy(item),
    centsToDollars(item.retail_price_cents),
    item.qty_on_hand,
    item.condition_grade === "NEW" ? "New" : `Used - ${conditionLabel(item.condition_grade)}`,
    item.condition_notes || listingCopy(item),
  ]);
  return toCsv(headers, rows);
}

export function ebayCsv(items: CatalogExportRow[]): string {
  const headers = ["Action", "CustomLabel", "Title", "Description", "Quantity", "StartPrice", "Condition", "ISBN", "SKU"];
  const rows = onlineRows(items).map((item) => [
    "Add",
    item.sku,
    item.author ? `${item.title} by ${item.author}` : item.title,
    listingCopy(item),
    item.qty_on_hand,
    centsToDollars(item.retail_price_cents),
    item.condition_grade === "NEW" ? "New" : conditionLabel(item.condition_grade),
    item.isbn_13 ?? "",
    item.sku,
  ]);
  return toCsv(headers, rows);
}

export function abebooksCsv(items: CatalogExportRow[]): string {
  const headers = ["sku", "title", "author", "isbn", "publisher", "price", "quantity", "condition", "description"];
  const rows = onlineRows(items).map((item) => [
    item.sku,
    item.title,
    item.author ?? "",
    item.isbn_13 ?? "",
    item.publisher ?? "",
    centsToDollars(item.retail_price_cents),
    item.qty_on_hand,
    item.condition_grade === "NEW" ? "New" : conditionLabel(item.condition_grade),
    item.condition_notes || listingCopy(item),
  ]);
  return toCsv(headers, rows);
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
