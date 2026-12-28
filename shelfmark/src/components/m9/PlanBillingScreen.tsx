// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { csrfFetch } from "@/lib/csrf-fetch";
import { useEffect, useState } from "react";
import { isNativeShell, NATIVE_BILLING_NOTICE } from "@/lib/native-shell";

type BillingPayload = {
  sandbox_label: string;
  live_charges: boolean;
  entitlements: {
    planTier: string;
    seatLimit: number;
    seatsUsed: number;
    whiteLabelEnabled: boolean;
    customDomainEnabled: boolean;
    billingStatus: string;
    trialEndsAt: string | null;
    showPoweredByBadge: boolean;
  };
  onboarding: Array<{ step_key: string; completed: boolean; completed_at: string | null }>;
  invoices: Array<{ stripe_invoice_id: string; amount_cents: number; currency: string; status: string; created_at: string }>;
  webhook: { configured: boolean; mode: string; last_event: string | null; processed: number; failed: number };
  rls_canary: { ok: boolean; tables: Array<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }> };
  buyback_rules: number;
};

async function api<T>(path: string): Promise<T> {
  const response = await csrfFetch(path);
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}

const STEP_LABEL: Record<string, string> = {
  store_profile: "Store Profile",
  brand_theme: "Brand & Theme",
  buyback_rules: "Buyback Rules Preset",
  sample_catalog: "Sample Catalog Toggle",
  launch_checklist: "Launch Checklist",
};

export function PlanBillingScreen({
  storeQuery,
  onError,
}: {
  storeQuery: string;
  onError: (value: string) => void;
}) {
  const [tab, setTab] = useState<"billing" | "readiness">("billing");
  const [data, setData] = useState<BillingPayload | null>(null);
  const [checkoutReady, setCheckoutReady] = useState(false);
  const [billingNote, setBillingNote] = useState("");

  useEffect(() => {
    api<BillingPayload>(`/api/v1/staff/billing?${storeQuery}`)
      .then(setData)
      .catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not load plan and billing."));
    csrfFetch(`/api/v1/billing/status?${storeQuery}`)
      .then(async (response) => {
        if (!response.ok) {
          setCheckoutReady(false);
          return;
        }
        const status = await response.json().catch(() => ({})) as { configured?: boolean };
        setCheckoutReady(status.configured === true);
      })
      .catch(() => setCheckoutReady(false));
  }, [storeQuery, onError]);

  async function startCheckout(interval: "month" | "year") {
    setBillingNote("");
    const response = await csrfFetch(`/api/v1/billing/checkout?${storeQuery}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ interval }),
    });
    const payload = await response.json().catch(() => ({})) as { error?: string; message?: string; url?: string };
    if (!response.ok || !payload.url) {
      setBillingNote(payload.message || "Online checkout activates once Stripe keys are connected — no card is charged here.");
      return;
    }
    window.location.assign(payload.url);
  }

  async function openPortal() {
    setBillingNote("");
    const response = await csrfFetch(`/api/v1/staff/billing/portal?${storeQuery}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    const payload = await response.json().catch(() => ({})) as { error?: string; url?: string };
    if (!response.ok || !payload.url) {
      setBillingNote(payload.error || "The billing portal is not set up yet.");
      return;
    }
    window.location.assign(payload.url);
  }

  if (!data) return <section className="card"><h1>Plan & Billing</h1><p className="muted">Loading entitlements…</p></section>;

  return (
    <div className="billing-screen">
      <section className="card">
        <p className="sandbox-banner">{data.sandbox_label}</p>
        <h1>Plan & Billing</h1>
        <p>Founder pricing is $49 a month or $499 a year for early independent bookstores.</p>
        <p>CypressBound Founder — $49/mo or $499/yr (14-day free trial)</p>
        {checkoutReady ? null : (
          <p className="muted">Online checkout activates once Stripe keys are connected — no card is charged here.</p>
        )}
        {isNativeShell() ? null : (
          <div className="toolbar">
            {checkoutReady ? (
              <>
                <button className="btn" type="button" onClick={() => { void startCheckout("month"); }}>Monthly</button>
                <button className="btn" type="button" onClick={() => { void startCheckout("year"); }}>Annual</button>
              </>
            ) : null}
            <button className="btn" type="button" onClick={() => { void openPortal(); }}>Open billing portal</button>
          </div>
        )}
        {billingNote ? <p className="banner match" role="status">{billingNote}</p> : null}
        {isNativeShell() ? <p className="muted">{NATIVE_BILLING_NOTICE}</p> : null}
        <div className="insights-tabs" role="tablist" aria-label="Billing sections">
          <button className={tab === "billing" ? "active" : ""} type="button" role="tab" aria-selected={tab === "billing"} onClick={() => setTab("billing")}>Plan & Billing</button>
          <button className={tab === "readiness" ? "active" : ""} type="button" role="tab" aria-selected={tab === "readiness"} onClick={() => setTab("readiness")}>Tenant Readiness</button>
        </div>
      </section>

      {tab === "billing" ? (
        <section className="card">
          <h2>Entitlements</h2>
          <div className="stats">
            <div className="stat"><span>Plan</span><b>{data.entitlements.planTier}</b></div>
            <div className="stat"><span>Seats</span><b>{data.entitlements.seatsUsed} / {data.entitlements.seatLimit}</b></div>
            <div className="stat"><span>White-label</span><b>{data.entitlements.whiteLabelEnabled ? "Unlocked" : "Powered by badge"}</b></div>
            <div className="stat"><span>Custom domain</span><b>{data.entitlements.customDomainEnabled ? "Unlocked" : "PRO only"}</b></div>
          </div>
          <p>Billing status: {data.entitlements.billingStatus}{data.entitlements.trialEndsAt ? ` · trial ends ${data.entitlements.trialEndsAt}` : ""}</p>
          <p className="muted">
            {data.entitlements.planTier === "STANDARD" || data.entitlements.showPoweredByBadge
              ? "STANDARD keeps the Powered by CypressBound badge."
              : "PRO unlocks full white-label and custom domains."}
          </p>
          <h2>Sandbox billing ledger</h2>
          {data.invoices.length === 0 ? <p className="muted">No sandbox invoices yet. Signed Stripe events record here without charging a card.</p> : (
            <ul className="launch-checklist">
              {data.invoices.map((invoice) => (
                <li key={invoice.stripe_invoice_id}>{invoice.stripe_invoice_id} · {(invoice.amount_cents / 100).toFixed(2)} {invoice.currency.toUpperCase()} · {invoice.status}</li>
              ))}
            </ul>
          )}
        </section>
      ) : (
        <section className="card">
          <h2>Tenant Readiness</h2>
          <ul className="launch-checklist">
            {data.onboarding.map((step) => (
              <li key={step.step_key}>{step.completed ? "Done" : "Open"} · {STEP_LABEL[step.step_key] || step.step_key}</li>
            ))}
            <li>Seat usage {data.entitlements.seatsUsed} of {data.entitlements.seatLimit}</li>
            <li>Store isolation {data.rls_canary.ok ? "is on for every billing table" : "needs attention"}</li>
            <li>Webhook health {data.webhook.mode} · {data.webhook.processed} processed · {data.webhook.failed} failed</li>
            <li>Buyback rules loaded: {data.buyback_rules}</li>
          </ul>
        </section>
      )}
    </div>
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
