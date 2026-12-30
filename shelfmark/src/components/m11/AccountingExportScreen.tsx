// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { csrfFetch } from "@/lib/csrf-fetch";
import { useMemo, useState } from "react";

type Line = { account: string; debit_cents: number; credit_cents: number; description: string };
type AccountMap = {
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

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function money(cents: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
}

export function AccountingExportScreen({ storeQuery, role, onError }: { storeQuery: string; role: string; onError: (value: string) => void }) {
  const canManage = role === "OWNER" || role === "CO_OWNER_MANAGER";
  const [system, setSystem] = useState<"QBO" | "XERO">("QBO");
  const [start, setStart] = useState(today());
  const [end, setEnd] = useState(today());
  const [lines, setLines] = useState<Line[]>([]);
  const [debits, setDebits] = useState(0);
  const [credits, setCredits] = useState(0);
  const balanced = debits === credits;
  const [map, setMap] = useState<AccountMap | null>(null);

  async function loadMap() {
    try {
      const response = await csrfFetch(`/api/v1/staff/accounting/map?${storeQuery}`);
      const data = await response.json() as { error?: string; map?: AccountMap };
      if (!response.ok) throw new Error(data.error || "Could not load the account map.");
      setMap(data.map ?? null);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not load the account map.");
    }
  }

  async function saveMap() {
    if (!map) return;
    try {
      const response = await csrfFetch(`/api/v1/staff/accounting/map?${storeQuery}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(map),
      });
      const data = await response.json() as { error?: string; map?: AccountMap };
      if (!response.ok) throw new Error(data.error || "Could not save the account map.");
      setMap(data.map ?? map);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not save the account map.");
    }
  }

  const query = useMemo(() => `${storeQuery}&system=${system}&start=${start}&end=${end}`, [storeQuery, system, start, end]);

  async function preview() {
    try {
      const response = await csrfFetch(`/api/v1/staff/accounting/export?${query}&preview=1`);
      const data = await response.json() as { error?: string; lines?: Line[]; total_debits_cents?: number; total_credits_cents?: number };
      if (!response.ok) throw new Error(data.error || "Could not preview the journal.");
      setLines(data.lines ?? []);
      setDebits(data.total_debits_cents ?? 0);
      setCredits(data.total_credits_cents ?? 0);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not preview the journal.");
    }
  }

  if (!canManage) {
    return (
      <section className="card">
        <h2>Daily exports</h2>
        <p className="muted">Only an owner or manager can export the books.</p>
      </section>
    );
  }

  return (
    <section className="accounting-screen card">
      <p className="eyebrow">QuickBooks Online and Xero</p>
      <h2>Daily exports</h2>
      <p className="muted">Gift card sales credit deferred liability. Redemptions move that liability into book sales and sales tax. Debits must equal credits to the cent. Account names and the Xero tax rate are saved per store.</p>
      <button className="btn" type="button" onClick={() => void loadMap()}>Load account map</button>
      {map ? (
        <div className="fields">
          {([
            ["sales_revenue_acct", "Sales account"],
            ["sales_tax_payable_acct", "Sales tax account"],
            ["tax_rate_name", "Xero tax rate"],
            ["tracking_name", "Xero tracking name"],
            ["tracking_option", "Xero tracking option"],
          ] as Array<[keyof AccountMap, string]>).map(([key, label]) => (
            <label key={key} className="field">{label}
              <input value={map[key] ?? ""} onChange={(event) => setMap({ ...map, [key]: event.target.value })} />
            </label>
          ))}
          <button className="btn" type="button" onClick={() => void saveMap()}>Save account map</button>
        </div>
      ) : null}
      <div className="fields">
        <label className="field">Start<input type="date" value={start} onChange={(event) => setStart(event.target.value)} /></label>
        <label className="field">End<input type="date" value={end} onChange={(event) => setEnd(event.target.value)} /></label>
      </div>
      <div className="toolbar">
        <button className={system === "QBO" ? "btn primary" : "btn"} type="button" onClick={() => setSystem("QBO")}>QuickBooks Online</button>
        <button className={system === "XERO" ? "btn primary" : "btn"} type="button" onClick={() => setSystem("XERO")}>Xero</button>
        <button className="btn" type="button" onClick={() => void preview()}>Preview journal</button>
        <button className="btn primary" type="button" onClick={() => { window.location.href = `/api/v1/staff/accounting/export?${query}`; }}>Download CSV</button>
      </div>
      <p className={balanced ? "muted" : "banner"}>Debits {money(debits)} · Credits {money(credits)} {balanced ? "· Balanced" : "· Out of balance"}</p>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Account</th><th>Debit</th><th>Credit</th><th>Description</th></tr></thead>
          <tbody>
            {lines.length === 0 ? <tr><td colSpan={4}>Preview a date range to see the journal.</td></tr> : lines.map((line, index) => (
              <tr key={`${line.account}-${index}`}>
                <td>{line.account}</td>
                <td>{line.debit_cents ? money(line.debit_cents) : ""}</td>
                <td>{line.credit_cents ? money(line.credit_cents) : ""}</td>
                <td>{line.description}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
