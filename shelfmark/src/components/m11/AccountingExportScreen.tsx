// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { csrfFetch } from "@/lib/csrf-fetch";
import { useMemo, useState } from "react";

type Line = { account: string; debit_cents: number; credit_cents: number; description: string };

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
      <p className="muted">Gift card sales credit deferred liability. Redemptions move that liability into book sales and sales tax. Debits must equal credits to the cent.</p>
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
