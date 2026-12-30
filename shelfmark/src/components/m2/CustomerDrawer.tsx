// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { csrfFetch } from "@/lib/csrf-fetch";
import { useEffect, useRef, useState } from "react";
import { CREDIT_BUCKET, CREDIT_ENTRY, money } from "@/lib/ui-labels";

type Hit = { id: string; display_name: string | null; email_normalized: string | null; phone_e164: string | null; tier_name: string | null };
type Profile = {
  customer: { id: string; display_name: string | null; email_normalized: string | null; phone_e164: string | null; tier_name: string | null; points_balance: number; qualifying_spend_cents: number; badges: string[] };
  nextTier: { tier_name: string; min_annual_spend_cents: number } | null;
  balances: { TRADE_IN: number; LOYALTY_REWARD: number; COFFEE_PERK: number };
  ledger: Array<{ id: string; credit_bucket: string; entry_type: string; amount_cents: number; note: string | null; created_at: string }>;
};

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await csrfFetch(path, { ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) } });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(data.error || "Request failed");
  return data;
}

export function CustomerDrawer({ open, storeQuery, onClose, onError, onOpened }: { open: boolean; storeQuery: string; onClose: () => void; onError: (value: string) => void; onOpened?: () => void }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [bucket, setBucket] = useState<"TRADE_IN" | "LOYALTY_REWARD" | "COFFEE_PERK">("TRADE_IN");
  const [amount, setAmount] = useState("5");
  const [mode, setMode] = useState<"redeem" | "issue">("redeem");
  const [usedSubtotal, setUsedSubtotal] = useState("20");
  const [notice, setNotice] = useState("");
  const [quick, setQuick] = useState({ name: "", contact: "" });
  const [busy, setBusy] = useState(false);
  const intent = useRef("");
  const opened = useRef(onOpened);
  opened.current = onOpened;

  useEffect(() => {
    if (open) opened.current?.();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    api<{ customers: Hit[] }>(`/api/customers?${storeQuery}&q=${encodeURIComponent(q)}`)
      .then((data) => setHits(data.customers))
      .catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not search customers."));
  }, [open, q, storeQuery]); // eslint-disable-line react-hooks/exhaustive-deps

  const openProfile = (id: string) => {
    api<Profile>(`/api/customers/${id}?${storeQuery}`)
      .then(setProfile)
      .catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not load that customer."));
  };

  if (!open) return null;
  const total = profile ? profile.balances.TRADE_IN + profile.balances.LOYALTY_REWARD + profile.balances.COFFEE_PERK : 0;
  const cents = Math.round(Number(amount || 0) * 100);
  const bucketBalance = profile ? profile.balances[bucket] : 0;
  const overBucket = mode === "redeem" && cents > bucketBalance;

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer" role="dialog" aria-label="Customer loyalty and store credit" onClick={(event) => event.stopPropagation()}>
        <div className="toolbar">
          <strong>Customer</strong>
          <button className="btn" type="button" onClick={onClose}>Close</button>
        </div>
        <input autoFocus value={q} onChange={(event) => setQ(event.target.value)} placeholder="Search phone, email, or name" />
        <ul className="request-list">
          {hits.map((hit) => (
            <li key={hit.id}>
              <button className="inquiry-row" type="button" onClick={() => openProfile(hit.id)}>
                <strong>{hit.display_name || "Customer"}</strong>
                <span className="muted customer-hit">{hit.tier_name || "Page Turner"} · {hit.phone_e164 || hit.email_normalized}</span>
              </button>
            </li>
          ))}
        </ul>
        {hits.length === 0 ? (
          <div className="fields">
            <label className="field">Name<input value={quick.name} onChange={(event) => setQuick({ ...quick, name: event.target.value })} /></label>
            <label className="field">Phone or email<input value={quick.contact} onChange={(event) => setQuick({ ...quick, contact: event.target.value })} /></label>
            <button className="btn primary" type="button" onClick={() => {
              const email = quick.contact.includes("@") ? quick.contact : "";
              const phone = email ? "" : quick.contact;
              api<{ customer: { id: string } }>(`/api/customers?${storeQuery}`, { method: "POST", body: JSON.stringify({ display_name: quick.name, email, phone, loyalty_enrolled: true }) })
                .then((data) => openProfile(data.customer.id))
                .catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not add the customer."));
            }}>Quick add customer</button>
          </div>
        ) : null}
        {profile ? (
          <>
            <p><span className="pill pill-received">{profile.customer.display_name || "Customer"}</span> · {profile.customer.tier_name || "Page Turner"} · {profile.customer.points_balance} points</p>
            {profile.customer.badges?.includes("FOUNDING_SUPPORTER") ? <p className="pill">Founding Supporter</p> : null}
            {profile.nextTier ? <p className="muted">{money(profile.customer.qualifying_spend_cents)} qualifying spend · next {profile.nextTier.tier_name} at {money(profile.nextTier.min_annual_spend_cents)}</p> : null}
            <p className="credit-total">{money(total)}</p>
            <div className="toolbar">
              {(["TRADE_IN", "LOYALTY_REWARD", "COFFEE_PERK"] as const).map((key) => (
                <button key={key} className={bucket === key ? "btn primary" : "btn"} type="button" onClick={() => setBucket(key)}>{CREDIT_BUCKET[key]} {money(profile.balances[key])}</button>
              ))}
            </div>
            <div className="toolbar">
              <button className={mode === "redeem" ? "btn primary" : "btn"} type="button" onClick={() => setMode("redeem")}>Redeem credit</button>
              <button className={mode === "issue" ? "btn primary" : "btn"} type="button" onClick={() => setMode("issue")}>Issue credit</button>
            </div>
            <div className="toolbar">
              {["5", "10", "25"].map((value) => <button key={value} className="btn" type="button" onClick={() => setAmount(value)}>${value}</button>)}
              <button className="btn" type="button" onClick={() => setAmount((bucketBalance / 100).toFixed(2))}>Use max</button>
              <input value={amount} onChange={(event) => setAmount(event.target.value)} />
            </div>
            {bucket === "TRADE_IN" && mode === "redeem" ? (
              <label className="field">Used-book subtotal ($)<input value={usedSubtotal} onChange={(event) => setUsedSubtotal(event.target.value)} /></label>
            ) : null}
            {mode === "redeem" ? <p className="muted">Max {money(bucketBalance)} from {CREDIT_BUCKET[bucket]}.</p> : null}
            {overBucket ? <p className="banner">Max {money(bucketBalance)}. That amount is more than the {CREDIT_BUCKET[bucket]} balance.</p> : null}
            <button className="btn copper" type="button" disabled={busy || cents <= 0 || overBucket} onClick={() => {
              if (busy || cents <= 0 || overBucket) return;
              const path = mode === "redeem" ? "redeem" : "grant";
              const body = mode === "redeem"
                ? { credit_bucket: bucket, amount_cents: cents, eligible_used_book_subtotal_cents: Math.round(Number(usedSubtotal) * 100) }
                : { credit_bucket: bucket, amount_cents: cents, entry_type: bucket === "TRADE_IN" ? "TRADE_IN_CREDIT" : bucket === "COFFEE_PERK" ? "FUNDRAISER_PERK" : "LOYALTY_REWARD" };
              if (!intent.current) intent.current = crypto.randomUUID();
              setBusy(true);
              api(`/api/customers/${profile.customer.id}/credit/${path}?${storeQuery}`, { method: "POST", headers: { "idempotency-key": intent.current }, body: JSON.stringify(body) })
                .then(() => { intent.current = ""; setNotice(`${mode === "redeem" ? "Redeemed" : "Issued"} ${money(cents)} in ${CREDIT_BUCKET[bucket]}.`); openProfile(profile.customer.id); })
                .catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not update credit."))
                .finally(() => setBusy(false));
            }}>{busy ? "Saving…" : `${mode === "redeem" ? "Redeem" : "Issue"} ${money(cents)}`}</button>
            {notice ? <div className="banner match">{notice}</div> : null}
            <h3>Recent credit</h3>
            {profile.ledger.map((row) => (
              <p key={row.id}>{CREDIT_BUCKET[row.credit_bucket] ?? "Store credit"} · {row.note || CREDIT_ENTRY[row.entry_type] || "Credit entry"} · {money(row.amount_cents)}</p>
            ))}
          </>
        ) : null}
      </aside>
    </div>
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
