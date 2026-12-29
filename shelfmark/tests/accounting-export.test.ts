// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { describe, expect, it } from "vitest";
import { buildJournal, renderQboCsv, renderXeroCsv, usDate } from "../src/lib/accounting-export";
import { sql, sqlOne } from "../src/lib/db";
import { ensureStoreReady } from "../src/lib/seed";

describe("accounting export formats and refunds", () => {
  it("uses official QBO and Xero headers, US dates, and grouped Xero journals", () => {
    const lines = [
      { account: "4000 Book & Retail Sales", debit_cents: 0, credit_cents: 1000, description: "Sales", name: "CypressBound" },
      { account: "2100 Sales Tax Payable", debit_cents: 0, credit_cents: 80, description: "Tax", name: "CypressBound" },
      { account: "1010 Cash Drawer", debit_cents: 1080, credit_cents: 0, description: "Cash", name: "CypressBound" },
    ];
    const qbo = renderQboCsv(lines, "CB-1", "2026-12-29");
    expect(qbo.split("\n")[0]).toBe("Journal No.,Journal Date,Account Name,Journal/Description,Debits,Credits,Name");
    expect(qbo).toContain("12/29/2026");
    expect(usDate("2026-12-29")).toBe("12/29/2026");

    const xero = renderXeroCsv(lines, "CypressBound day", "2026-12-29", { taxRate: "Tax Exempt", trackingName: "Region", trackingOption: "Hill Country" });
    const rows = xero.trim().split("\n");
    expect(rows[0]).toBe("*Narration,*Date,Description,*AccountCode,*TaxRate,*Amount,TrackingName1,TrackingOption1");
    expect(rows[1]).toContain("CypressBound day");
    expect(rows[1]).toContain("12/29/2026");
    expect(rows[1]).toContain("Tax Exempt");
    expect(rows[2]?.startsWith(",,")).toBe(true);
    expect(xero).not.toContain("BAS Excluded");
  });

  it("posts a later partial refund on the refund date and keeps the journal balanced", async () => {
    await ensureStoreReady();
    const store = await sqlOne<{ id: string }>(`select id from stores where slug = 'the-printed-page-ingram'`);
    const payment = await sqlOne<{ id: string }>(
      `insert into payment_transactions (
         store_id, order_ref, idempotency_key, provider, subtotal_cents, tax_cents, total_cents, status, created_at
       ) values ($1,'SALE-REFUND-DAY','acct-refund-sale','CASH',1000,80,1080,'PARTIALLY_REFUNDED','2026-12-20T15:00:00Z')
       returning id`,
      [store!.id],
    );
    await sql(
      `insert into payment_refund_requests (store_id, idempotency_key, payment_id, amount_cents, created_at)
       values ($1,'acct-refund-1',$2,540,'2026-12-21T15:00:00Z')`,
      [store!.id, payment!.id],
    );
    await sql(`update payment_transactions set refunded_cents = 540 where id = $1`, [payment!.id]);

    const saleDay = await buildJournal(store!.id, "2026-12-20", "2026-12-20");
    expect(saleDay.debit_cents).toBe(saleDay.credit_cents);
    expect(saleDay.lines.some((line) => line.description.includes("SALE-REFUND-DAY") && line.credit_cents === 1000)).toBe(true);

    const refundDay = await buildJournal(store!.id, "2026-12-21", "2026-12-21");
    expect(refundDay.debit_cents).toBe(refundDay.credit_cents);
    expect(refundDay.lines.some((line) => line.description.includes("Refund") && line.description.includes("SALE-REFUND-DAY"))).toBe(true);
    expect(refundDay.lines.some((line) => line.description === "Sales SALE-REFUND-DAY")).toBe(false);
  });
});
