// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "./db";
import { csvEscape, toCsv } from "./money";

export type AccountMap = {
  store_id: string;
  target_system: "QBO" | "XERO";
  sales_revenue_acct: string;
  sales_tax_payable_acct: string;
  buyback_cogs_acct: string;
  store_credit_liability_acct: string;
  gift_card_liability_acct: string;
  clearing_square_acct: string;
  clearing_stripe_acct: string;
  clearing_external_acct: string;
  clearing_cash_acct: string;
  processor_fee_expense_acct: string;
  tax_rate_name: string;
  tracking_name: string | null;
  tracking_option: string | null;
};

export type JournalLine = {
  account: string;
  debit_cents: number;
  credit_cents: number;
  description: string;
  name: string;
};

function add(lines: JournalLine[], account: string, debit: number, credit: number, description: string, name = "CypressBound") {
  if (debit === 0 && credit === 0) return;
  lines.push({
    account,
    debit_cents: Math.max(0, debit),
    credit_cents: Math.max(0, credit),
    description,
    name,
  });
}

function clearingAccount(map: AccountMap, provider: string): string {
  if (provider === "SQUARE") return map.clearing_square_acct;
  if (provider === "STRIPE_CONNECT") return map.clearing_stripe_acct;
  if (provider === "EXTERNAL_TERMINAL" || provider === "CLOVER_REST_PAY") return map.clearing_external_acct;
  if (provider === "CASH") return map.clearing_cash_acct;
  if (provider === "GIFT_CARD") return map.gift_card_liability_acct;
  if (provider === "STORE_CREDIT") return map.store_credit_liability_acct;
  return map.clearing_cash_acct;
}

export async function loadAccountMap(storeId: string): Promise<AccountMap> {
  await sql(`insert into accounting_account_maps (store_id) values ($1) on conflict (store_id) do nothing`, [storeId]);
  const row = await sqlOne<AccountMap>(`select * from accounting_account_maps where store_id = $1`, [storeId]);
  if (!row) throw new Error("Accounting map is missing.");
  return row;
}

export async function saveAccountMap(storeId: string, patch: Partial<AccountMap>, actor: string): Promise<AccountMap> {
  const current = await loadAccountMap(storeId);
  const next = { ...current, ...patch, store_id: storeId };
  await sql(
    `update accounting_account_maps set
       target_system = $2,
       sales_revenue_acct = $3,
       sales_tax_payable_acct = $4,
       buyback_cogs_acct = $5,
       store_credit_liability_acct = $6,
       gift_card_liability_acct = $7,
       clearing_square_acct = $8,
       clearing_stripe_acct = $9,
       clearing_external_acct = $10,
       clearing_cash_acct = $11,
       processor_fee_expense_acct = $12,
       tax_rate_name = $13,
       tracking_name = $14,
       tracking_option = $15,
       updated_by = $16,
       updated_at = now()
     where store_id = $1`,
    [
      storeId,
      next.target_system === "XERO" ? "XERO" : "QBO",
      next.sales_revenue_acct,
      next.sales_tax_payable_acct,
      next.buyback_cogs_acct,
      next.store_credit_liability_acct,
      next.gift_card_liability_acct,
      next.clearing_square_acct,
      next.clearing_stripe_acct,
      next.clearing_external_acct,
      next.clearing_cash_acct,
      next.processor_fee_expense_acct,
      next.tax_rate_name || "Tax Exempt",
      next.tracking_name || null,
      next.tracking_option || null,
      actor,
    ],
  );
  return loadAccountMap(storeId);
}

export async function buildJournal(storeId: string, start: string, end: string): Promise<{
  lines: JournalLine[];
  debit_cents: number;
  credit_cents: number;
  map: AccountMap;
}> {
  const map = await loadAccountMap(storeId);
  const lines: JournalLine[] = [];

  const payments = await sql<{
    id: string;
    order_ref: string;
    provider: string;
    subtotal_cents: number;
    tax_cents: number;
    total_cents: number;
    platform_fee_cents: number;
    refunded_cents: number;
    status: string;
  }>(
    `select id, order_ref, provider, subtotal_cents, tax_cents, total_cents, platform_fee_cents, refunded_cents, status
       from payment_transactions
      where store_id = $1
        and created_at::date >= $2::date
        and created_at::date <= $3::date
        and status in ('CAPTURED', 'PARTIALLY_REFUNDED', 'REFUNDED')`,
    [storeId, start, end],
  );

  for (const payment of payments) {
    if (payment.total_cents <= 0) continue;
    const giftSale = payment.order_ref.startsWith("GC-");
    add(lines, clearingAccount(map, payment.provider), payment.total_cents, 0, `${payment.provider} ${payment.order_ref}`);
    if (giftSale) {
      add(lines, map.gift_card_liability_acct, 0, payment.total_cents, `Gift card liability ${payment.order_ref}`);
    } else {
      const tax = Math.min(payment.tax_cents, payment.total_cents);
      const sales = payment.total_cents - tax;
      add(lines, map.sales_revenue_acct, 0, sales, `Sales ${payment.order_ref}`);
      add(lines, map.sales_tax_payable_acct, 0, tax, `Sales tax ${payment.order_ref}`);
    }
    if (payment.platform_fee_cents > 0) {
      add(lines, map.processor_fee_expense_acct, payment.platform_fee_cents, 0, `Processor fee ${payment.order_ref}`);
      add(lines, clearingAccount(map, payment.provider), 0, payment.platform_fee_cents, `Processor fee clearing ${payment.order_ref}`);
    }
  }

  const refunds = await sql<{
    payment_id: string;
    amount_cents: number;
    order_ref: string;
    provider: string;
    tax_cents: number;
    total_cents: number;
  }>(
    `select r.payment_id, r.amount_cents, p.order_ref, p.provider, p.tax_cents, p.total_cents
       from payment_refund_requests r
       join payment_transactions p on p.id = r.payment_id and p.store_id = r.store_id
      where r.store_id = $1
        and r.created_at::date >= $2::date
        and r.created_at::date <= $3::date`,
    [storeId, start, end],
  );
  for (const refund of refunds) {
    if (refund.amount_cents <= 0 || refund.total_cents <= 0) continue;
    const giftSale = refund.order_ref.startsWith("GC-");
    add(lines, clearingAccount(map, refund.provider), 0, refund.amount_cents, `Refund ${refund.provider} ${refund.order_ref}`);
    if (giftSale) {
      add(lines, map.gift_card_liability_acct, refund.amount_cents, 0, `Gift card refund ${refund.order_ref}`);
    } else {
      const tax = Math.min(refund.tax_cents, Math.round((refund.tax_cents * refund.amount_cents) / refund.total_cents));
      const sales = refund.amount_cents - tax;
      add(lines, map.sales_revenue_acct, sales, 0, `Refund sales ${refund.order_ref}`);
      add(lines, map.sales_tax_payable_acct, tax, 0, `Refund sales tax ${refund.order_ref}`);
    }
  }

  const giftIssues = await sql<{ delta_cents: number; event_type: string }>(
    `select delta_cents, event_type
       from gift_card_ledger
      where store_id = $1
        and created_at::date >= $2::date
        and created_at::date <= $3::date
        and event_type in ('ISSUE', 'RELOAD', 'VOID')
        and payment_tx_id is null`,
    [storeId, start, end],
  );
  for (const event of giftIssues) {
    if (event.event_type === "VOID") {
      add(lines, map.gift_card_liability_acct, Math.abs(event.delta_cents), 0, "Gift card void");
      add(lines, map.clearing_cash_acct, 0, Math.abs(event.delta_cents), "Gift card void cash");
    } else {
      add(lines, map.clearing_cash_acct, event.delta_cents, 0, `Gift card ${event.event_type.toLowerCase()}`);
      add(lines, map.gift_card_liability_acct, 0, event.delta_cents, `Gift card liability ${event.event_type.toLowerCase()}`);
    }
  }

  const buybacks = await sql<{ total_credit_cents: number; total_cash_cents: number; buyback_number: string }>(
    `select total_credit_cents, total_cash_cents, buyback_number
       from buyback_transactions
      where store_id = $1
        and created_at::date >= $2::date
        and created_at::date <= $3::date
        and is_sample = false`,
    [storeId, start, end],
  );
  for (const buyback of buybacks) {
    const credit = Number(buyback.total_credit_cents) || 0;
    const cash = Number(buyback.total_cash_cents) || 0;
    if (credit > 0) {
      add(lines, map.buyback_cogs_acct, credit, 0, `Buyback ${buyback.buyback_number}`);
      add(lines, map.store_credit_liability_acct, 0, credit, `Store credit issued ${buyback.buyback_number}`);
    }
    if (cash > 0) {
      add(lines, map.buyback_cogs_acct, cash, 0, `Cash buyback ${buyback.buyback_number}`);
      add(lines, map.clearing_cash_acct, 0, cash, `Cash buyback payout ${buyback.buyback_number}`);
    }
  }

  const credits = await sql<{ amount_cents: number; entry_type: string; credit_bucket: string }>(
    `select amount_cents, entry_type, credit_bucket
       from store_credit_ledger
      where store_id = $1
        and created_at::date >= $2::date
        and created_at::date <= $3::date
        and entry_type in ('LOYALTY_REWARD', 'FUNDRAISER_PERK')`,
    [storeId, start, end],
  );
  for (const entry of credits) {
    const amount = Math.abs(Number(entry.amount_cents) || 0);
    add(lines, map.sales_revenue_acct, amount, 0, `${entry.credit_bucket} credit issued`);
    add(lines, map.store_credit_liability_acct, 0, amount, `${entry.credit_bucket} liability`);
  }

  const debit = lines.reduce((sum, line) => sum + line.debit_cents, 0);
  const credit = lines.reduce((sum, line) => sum + line.credit_cents, 0);
  return { lines, debit_cents: debit, credit_cents: credit, map };
}

export function journalBalanced(debit: number, credit: number): boolean {
  return debit === credit;
}

function accountCode(account: string): string {
  const match = account.match(/^(\d{3,6})\b/);
  return match?.[1] ?? account;
}

export function usDate(isoDate: string): string {
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return isoDate;
  return `${match[2]}/${match[3]}/${match[1]}`;
}

export function renderQboCsv(lines: JournalLine[], journalNo: string, journalDate: string): string {
  const date = usDate(journalDate);
  return toCsv(
    ["Journal No.", "Journal Date", "Account Name", "Journal/Description", "Debits", "Credits", "Name"],
    lines.map((line) => [
      journalNo,
      date,
      line.account,
      line.description,
      line.debit_cents ? (line.debit_cents / 100).toFixed(2) : "",
      line.credit_cents ? (line.credit_cents / 100).toFixed(2) : "",
      line.name,
    ]),
  );
}

export function renderXeroCsv(
  lines: JournalLine[],
  narration: string,
  journalDate: string,
  options?: { taxRate?: string; trackingName?: string | null; trackingOption?: string | null },
): string {
  const date = usDate(journalDate);
  const taxRate = options?.taxRate || "Tax Exempt";
  const trackingName = options?.trackingName || "";
  const trackingOption = options?.trackingOption || "";
  const rows: Array<Array<string | number>> = [];
  lines.forEach((line, index) => {
    const amount = line.debit_cents ? line.debit_cents / 100 : -(line.credit_cents / 100);
    rows.push([
      index === 0 ? narration : "",
      index === 0 ? date : "",
      line.description,
      accountCode(line.account),
      taxRate,
      amount.toFixed(2),
      trackingName,
      trackingOption,
    ]);
  });
  return toCsv(
    ["*Narration", "*Date", "Description", "*AccountCode", "*TaxRate", "*Amount", "TrackingName1", "TrackingOption1"],
    rows,
  );
}

export function formulaSafeCsv(body: string): boolean {
  return body.split(/\r?\n/).every((line) => {
    if (!line) return true;
    const cells = line.replace(/"[^"]*"/g, "\"\"").split(",");
    return cells.every((cell) => {
      const text = cell.trim();
      if (!text) return true;
      if (/^-?\d+(\.\d+)?$/.test(text)) return true;
      return !/^[=+\-@\t\r]/.test(text);
    });
  });
}

export { csvEscape };
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
