// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "./db";
import { allocateCode } from "./inventory";
import { isValidIsbn13, normalizeScan } from "./isbn";

export const SPECIAL_ORDER_STATUSES = [
  "REQUESTED",
  "ORDERED",
  "ARRIVED",
  "READY_FOR_PICKUP",
  "PICKED_UP",
  "CANCELLED",
] as const;

export type SpecialOrderStatus = (typeof SPECIAL_ORDER_STATUSES)[number];

export type SpecialOrder = {
  id: string;
  store_id: string;
  order_number: string;
  customer_id: string | null;
  customer_name: string;
  customer_contact: string;
  isbn_13: string | null;
  title: string;
  author: string | null;
  qty: number;
  order_kind: "SPECIAL_ORDER" | "PRE_ORDER";
  release_date: string | null;
  deposit_cents: number;
  po_id: string | null;
  status: SpecialOrderStatus;
  arrival_notified_at: string | null;
  notes: string | null;
  created_by_sub: string;
  created_by_name: string | null;
  created_at: string;
  updated_at: string;
};

export function normalizeSpecialOrderStatus(value: unknown): SpecialOrderStatus | "ALL" {
  const status = typeof value === "string" ? value.trim().toUpperCase().replaceAll(" ", "_") : "";
  if ((SPECIAL_ORDER_STATUSES as readonly string[]).includes(status)) return status as SpecialOrderStatus;
  return "ALL";
}

export function publicSpecialOrder(row: SpecialOrder) {
  return {
    ...row,
    status: String(row.status).toUpperCase() as SpecialOrderStatus,
    order_label: row.order_number.startsWith("#") ? row.order_number : `#${row.order_number}`,
    kind_label: row.order_kind === "PRE_ORDER" ? "Pre-order" : "Special order",
  };
}

export function isbnOnlyValue(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const compact = value.replace(/[^0-9Xx]/g, "").toUpperCase();
  const scan = normalizeScan(value);
  if (!scan.isbn13 || !isValidIsbn13(scan.isbn13)) return null;
  if (compact === scan.isbn13 || compact === scan.isbn10) return scan.isbn13;
  return null;
}

export async function lookupCatalogBook(storeId: string, isbn: string) {
  return sqlOne<{ title: string; author: string | null; isbn_13: string | null; retail_price_cents: number | null; cost_cents: number | null }>(
    `select title, author, isbn_13, retail_price_cents, cost_cents
       from catalog_items
      where store_id = $1 and archived_at is null and isbn_13 = $2
      order by updated_at desc
      limit 1`,
    [storeId, isbn],
  );
}

function cleanIsbn(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const scan = normalizeScan(value);
  if (scan.checkDigitFailed) throw Object.assign(new Error("That book number check digit failed."), { status: 400 });
  if (scan.isbn13 && isValidIsbn13(scan.isbn13)) return scan.isbn13;
  return null;
}

export async function listSpecialOrders(storeId: string, status: unknown, query: unknown) {
  const filter = normalizeSpecialOrderStatus(status);
  const q = typeof query === "string" ? query.trim() : "";
  const rows = await sql<SpecialOrder>(
    `select * from special_orders
      where store_id = $1
        and ($2 = 'ALL' or upper(status) = $2)
        and ($3 = '' or customer_name ilike $4 or title ilike $4 or coalesce(isbn_13, '') ilike $4 or order_number ilike $4)
      order by updated_at desc
      limit 300`,
    [storeId, filter, q, `%${q}%`],
  );
  return rows.map(publicSpecialOrder).filter((row) => filter === "ALL" || row.status === filter);
}

export async function createSpecialOrder(input: {
  storeId: string;
  userSub: string;
  userName: string;
  customerName: unknown;
  customerContact: unknown;
  isbn?: unknown;
  title: unknown;
  author?: unknown;
  qty?: unknown;
  orderKind?: unknown;
  releaseDate?: unknown;
  depositCents?: unknown;
  notes?: unknown;
}) {
  const customerName = typeof input.customerName === "string" ? input.customerName.trim() : "";
  const customerContact = typeof input.customerContact === "string" ? input.customerContact.trim() : "";
  const rawTitle = typeof input.title === "string" ? input.title.trim() : "";
  if (!customerName) throw Object.assign(new Error("Add the customer name."), { status: 400 });
  if (!customerContact) throw Object.assign(new Error("Add an email or phone number."), { status: 400 });
  const isbnFromTitle = isbnOnlyValue(rawTitle);
  const isbn = cleanIsbn(input.isbn) || isbnFromTitle;
  let title = isbnFromTitle ? "" : rawTitle;
  let author = typeof input.author === "string" ? input.author.trim() || null : null;
  if (isbn) {
    const catalog = await lookupCatalogBook(input.storeId, isbn);
    if (catalog?.title && !isbnOnlyValue(catalog.title)) {
      if (!title) title = catalog.title;
      if (!author && catalog.author) author = catalog.author;
    }
  }
  if (isbnFromTitle && !title) {
    throw Object.assign(new Error("Enter the book title — we moved that ISBN into the ISBN box."), { status: 400 });
  }
  if (!title) throw Object.assign(new Error("Enter the book title."), { status: 400 });
  if (isbnOnlyValue(title)) {
    throw Object.assign(new Error("Enter the book title — we moved that ISBN into the ISBN box."), { status: 400 });
  }
  const qty = Math.max(1, Math.round(Number(input.qty) || 1));
  const kind = String(input.orderKind || "").toUpperCase() === "PRE_ORDER" ? "PRE_ORDER" : "SPECIAL_ORDER";
  const release = typeof input.releaseDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input.releaseDate) ? input.releaseDate : null;
  const deposit = Math.max(0, Math.round(Number(input.depositCents) || 0));
  const orderNumber = await allocateCode(
    input.storeId,
    "special-order",
    (n) => `SO-${String(n).padStart(4, "0")}`,
    `select id from special_orders where store_id = $1 and order_number = $2`,
  );
  const row = await sqlOne<SpecialOrder>(
    `insert into special_orders (
       store_id, order_number, customer_name, customer_contact, isbn_13, title, author, qty,
       order_kind, release_date, deposit_cents, status, notes, created_by_sub, created_by_name
     ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'REQUESTED',$12,$13,$14)
     returning *`,
    [
      input.storeId,
      orderNumber,
      customerName,
      customerContact,
      isbn,
      title,
      author,
      qty,
      kind,
      release,
      deposit,
      typeof input.notes === "string" ? input.notes.trim() || null : null,
      input.userSub,
      input.userName,
    ],
  );
  return publicSpecialOrder(row!);
}

async function loadOrder(storeId: string, id: string) {
  const row = await sqlOne<SpecialOrder>(`select * from special_orders where store_id = $1 and id = $2`, [storeId, id]);
  if (!row) throw Object.assign(new Error("That special order was not found."), { status: 404 });
  return row;
}

const SPECIAL_ORDER_NEXT: Record<SpecialOrderStatus, SpecialOrderStatus[]> = {
  REQUESTED: ["ORDERED", "ARRIVED", "CANCELLED"],
  ORDERED: ["ARRIVED", "CANCELLED"],
  ARRIVED: ["READY_FOR_PICKUP", "CANCELLED"],
  READY_FOR_PICKUP: ["PICKED_UP", "CANCELLED"],
  PICKED_UP: [],
  CANCELLED: [],
};

export async function updateSpecialOrderStatus(storeId: string, id: string, status: SpecialOrderStatus) {
  const current = await loadOrder(storeId, id);
  const from = String(current.status).toUpperCase() as SpecialOrderStatus;
  if (from === status) return publicSpecialOrder(current);
  if (from === "PICKED_UP") {
    throw Object.assign(new Error("A picked-up order stays picked up."), { status: 400 });
  }
  if (from === "CANCELLED") {
    throw Object.assign(new Error("A cancelled order stays cancelled."), { status: 400 });
  }
  if (!SPECIAL_ORDER_NEXT[from]?.includes(status)) {
    throw Object.assign(new Error("That special order cannot move back to an earlier step."), { status: 400 });
  }
  const row = await sqlOne<SpecialOrder>(
    `update special_orders
        set status = $3,
            arrival_notified_at = case when $3 = 'READY_FOR_PICKUP' then now() else arrival_notified_at end,
            updated_at = now()
      where store_id = $1 and id = $2
      returning *`,
    [storeId, id, status],
  );
  return publicSpecialOrder(row!);
}

export async function notifySpecialOrder(storeId: string, id: string) {
  const current = await loadOrder(storeId, id);
  if (String(current.status).toUpperCase() !== "ARRIVED" && String(current.status).toUpperCase() !== "READY_FOR_PICKUP") {
    throw Object.assign(new Error("Notify the customer after the book has arrived."), { status: 400 });
  }
  const webhook = process.env.SPECIAL_ORDER_WEBHOOK_URL?.trim() ?? "";
  let delivery: "PROVIDER" | "LOCAL_LOG" = "LOCAL_LOG";
  if (webhook) {
    const response = await fetch(webhook, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        order_number: current.order_number,
        customer_name: current.customer_name,
        customer_contact: current.customer_contact,
        title: current.title,
      }),
    });
    if (!response.ok) throw Object.assign(new Error("The customer message sender did not accept this notice."), { status: 502 });
    delivery = "PROVIDER";
  } else {
    console.info(`special order local notice store=${storeId} order=${current.order_number}`);
  }
  const order = await updateSpecialOrderStatus(storeId, id, "READY_FOR_PICKUP");
  return {
    order,
    delivery_mode: delivery,
    notice: delivery === "PROVIDER"
      ? "Customer notice sent."
      : "Marked ready for pickup. No outside message went out. Call or text the customer, or connect a message sender when you are ready.",
  };
}

export async function addSpecialOrderToWholesale(storeId: string, id: string) {
  const order = await loadOrder(storeId, id);
  if (String(order.status).toUpperCase() !== "REQUESTED") {
    throw Object.assign(new Error("Only a requested special order can be added to a wholesale order."), { status: 400 });
  }
  if (!order.isbn_13) throw Object.assign(new Error("Add a valid ISBN before putting this book on a wholesale order."), { status: 400 });
  const vendor = await sqlOne<{ id: string; distributor_channel: string }>(
    `select id, distributor_channel from vendors where store_id = $1 and vendor_code = 'INGRAM' and is_active = true limit 1`,
    [storeId],
  );
  if (!vendor) throw Object.assign(new Error("Add the Ingram vendor before building a wholesale order."), { status: 400 });
  let po = await sqlOne<{ id: string }>(
    `select id from purchase_orders
      where store_id = $1 and vendor_id = $2 and status = 'DRAFT' and is_sample = false
      order by created_at desc limit 1`,
    [storeId, vendor.id],
  );
  if (!po) {
    const day = new Date().toISOString().slice(0, 10).replaceAll("-", "");
    const poNumber = await allocateCode(
      storeId,
      `po-ING-${day}`,
      (n) => (n === 1 ? `ING-${day}` : `ING-${day}-${String(n).padStart(2, "0")}`),
      `select id from purchase_orders where store_id = $1 and po_number = $2`,
    );
    po = await sqlOne<{ id: string }>(
      `insert into purchase_orders (store_id, po_number, vendor_id, distributor_channel, status, order_date, notes)
       values ($1,$2,$3,$4,'DRAFT', current_date, 'Special orders')
       returning id`,
      [storeId, poNumber, vendor.id, vendor.distributor_channel],
    );
  }
  const count = await sqlOne<{ n: string }>(
    `select count(*)::text as n from purchase_order_lines where store_id = $1 and purchase_order_id = $2`,
    [storeId, po!.id],
  );
  const catalog = await lookupCatalogBook(storeId, order.isbn_13);
  const listCents = catalog?.retail_price_cents ?? null;
  const wholesaleCents = catalog?.cost_cents ?? (listCents == null ? null : Math.round(listCents * 0.6));
  await sql(
    `insert into purchase_order_lines (
       store_id, purchase_order_id, line_no, isbn_13, description, qty_ordered, unit_list_cents, est_wholesale_cents, discount_code, discount_pct, returnable_flag, catalog_item_id, special_order_id
     ) values ($1,$2,$3,$4,$5,$6,$7,$8,'REG',40,true,(
       select id from catalog_items where store_id = $1 and archived_at is null and isbn_13 = $4 order by updated_at desc limit 1
     ),$9)`,
    [storeId, po!.id, Number(count?.n ?? 0) + 1, order.isbn_13, order.title, order.qty, listCents, wholesaleCents, order.id],
  );
  const updated = await sqlOne<SpecialOrder>(
    `update special_orders set status = 'ORDERED', po_id = $3, updated_at = now()
      where store_id = $1 and id = $2 returning *`,
    [storeId, id, po!.id],
  );
  return publicSpecialOrder(updated!);
}

export async function markMatchingSpecialOrdersArrived(storeId: string, isbns: string[]) {
  const matched: SpecialOrder[] = [];
  for (const isbn of isbns) {
    if (!isbn) continue;
    const rows = await sql<SpecialOrder>(
      `update special_orders
          set status = 'ARRIVED', updated_at = now()
        where store_id = $1
          and isbn_13 = $2
          and upper(status) in ('REQUESTED', 'ORDERED')
        returning *`,
      [storeId, isbn],
    );
    matched.push(...rows);
  }
  return matched.map(publicSpecialOrder);
}
