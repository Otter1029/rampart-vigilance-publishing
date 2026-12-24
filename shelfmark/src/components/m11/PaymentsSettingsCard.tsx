// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { csrfFetch } from "@/lib/csrf-fetch";
import { useEffect, useState } from "react";
import { CloverPayDisplayCard } from "../m12/CloverPayDisplayCard";

type Provider = {
  provider: "SQUARE" | "STRIPE_CONNECT" | "EXTERNAL_TERMINAL" | "CLOVER_REST_PAY";
  is_default: boolean;
  is_enabled: boolean;
  mode: string;
  connected_account_id: string | null;
  terminal_location_id: string | null;
  platform_fee_bps: number;
  platform_fee_fixed_cts: number;
};

const LABELS: Record<Provider["provider"], { title: string; copy: string }> = {
  SQUARE: { title: "Square", copy: "Keep The Printed Page on the existing Square register and catalog sync." },
  STRIPE_CONNECT: { title: "Stripe Connect & Terminal", copy: "Sandbox Terminal readers such as WisePOS E. Live charges stay gated." },
  EXTERNAL_TERMINAL: { title: "External Terminal (BYOP)", copy: "Ring the sale on a bank terminal, then record the approval code here." },
  CLOVER_REST_PAY: { title: "Clover REST Pay Display", copy: "Send the sale to the paired Clover counter display. Live charges stay gated." },
};

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await csrfFetch(path, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
  });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}

function squareEnvironmentLabel(value: string | undefined): "Sandbox" | "Production" {
  return (value || "").trim().toLowerCase() === "sandbox" ? "Sandbox" : "Production";
}

export function PaymentsSettingsCard({ storeQuery, storeId, role, squareEnvironment, onError }: { storeQuery: string; storeId: string; role: string; squareEnvironment?: string; onError: (value: string) => void }) {
  const canManage = role === "OWNER" || role === "CO_OWNER_MANAGER";
  const [providers, setProviders] = useState<Provider[]>([]);
  const [squareBadge, setSquareBadge] = useState<"Sandbox" | "Production">(squareEnvironmentLabel(squareEnvironment));
  const [notice, setNotice] = useState("");

  async function load() {
    const data = await api<{ providers: Provider[] }>(`/api/v1/staff/payments/providers?${storeQuery}`);
    setProviders(data.providers);
    const settings = await api<{ square?: { environment?: string } }>(`/api/settings?${storeQuery}`);
    setSquareBadge(squareEnvironmentLabel(settings.square?.environment || squareEnvironment));
  }

  useEffect(() => {
    if (!canManage) return;
    void load().catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not load payment providers."));
    // load closes over storeQuery; rerun when the store or role changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canManage, onError, squareEnvironment, storeQuery]);

  async function save(provider: Provider, patch: Partial<Provider> & { is_default?: boolean }) {
    try {
      const data = await api<{ providers: Provider[] }>(`/api/v1/staff/payments/providers?${storeQuery}`, {
        method: "PUT",
        body: JSON.stringify({ provider: provider.provider, ...patch }),
      });
      setProviders(data.providers);
      setNotice("Payment settings saved in sandbox mode.");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not save payment settings.");
    }
  }

  if (!canManage) {
    return (
      <section className="card">
        <h2>Payments</h2>
        <p className="muted">Only an owner or manager can change payment providers.</p>
      </section>
    );
  }

  return (
    <section className="payments-screen">
      <div className="insights-head">
        <div>
          <p className="eyebrow">{squareBadge} checkout</p>
          <h2>Payments</h2>
          <p className="muted">Choose Square, Stripe Connect Terminal, Clover REST Pay Display, or an existing external reader. Square follows the {squareBadge} environment saved in Store and Square settings.</p>
        </div>
        <span className="sandbox-banner">{squareBadge}{squareBadge === "Sandbox" ? " · live charges off" : ""}</span>
      </div>
      {notice ? <p className="muted">{notice}</p> : null}
      <div className="provider-grid">
        {providers.map((provider) => (
          <article key={provider.provider} className={`card provider-card${provider.is_default ? " is-default" : ""}`}>
            <p className="eyebrow">{provider.provider === "SQUARE" ? squareBadge : provider.mode === "LIVE" ? "Live" : "Sandbox"}</p>
            <h3>{LABELS[provider.provider].title}</h3>
            <p className="muted">{LABELS[provider.provider].copy}</p>
            {provider.provider === "STRIPE_CONNECT" ? (
              <div className="fields">
                <label className="field">Connected account
                  <input defaultValue={provider.connected_account_id ?? ""} onBlur={(event) => void save(provider, { connected_account_id: event.target.value })} />
                </label>
                <label className="field">Terminal location
                  <input defaultValue={provider.terminal_location_id ?? ""} onBlur={(event) => void save(provider, { terminal_location_id: event.target.value })} />
                </label>
                <label className="field">Platform fee bps
                  <input type="number" min={0} max={500} defaultValue={provider.platform_fee_bps} onBlur={(event) => void save(provider, { platform_fee_bps: Number(event.target.value) })} />
                </label>
                <label className="field">Platform fee cents
                  <input type="number" min={0} max={500} defaultValue={provider.platform_fee_fixed_cts} onBlur={(event) => void save(provider, { platform_fee_fixed_cts: Number(event.target.value) })} />
                </label>
              </div>
            ) : null}
            <div className="toolbar">
              <button className={provider.is_default ? "btn primary" : "btn"} type="button" onClick={() => void save(provider, { is_default: true, is_enabled: true })}>
                {provider.is_default ? "Default provider" : "Make default"}
              </button>
              <button className="btn" type="button" onClick={() => void save(provider, { is_enabled: !provider.is_enabled })}>
                {provider.is_enabled ? "Enabled" : "Disabled"}
              </button>
              <button className="btn" type="button" onClick={() => {
                if (provider.provider === "STRIPE_CONNECT") {
                  api(`/api/v1/staff/payments/stripe/connection-token?${storeQuery}`, { method: "POST", body: "{}" })
                    .then(() => setNotice("Stripe Terminal sandbox connection token issued."))
                    .catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not test Stripe Terminal."));
                  return;
                }
                if (provider.provider === "SQUARE") {
                  csrfFetch(`/api/v1/square/connection/test`, {
                    method: "POST",
                    headers: { "content-type": "application/json", "x-store-id": storeId, "idempotency-key": crypto.randomUUID() },
                    body: JSON.stringify({ environment: squareBadge === "Production" ? "PRODUCTION" : "SANDBOX" }),
                  }).then(async (response) => {
                    const payload = await response.json().catch(() => ({})) as { error?: { message?: string } | string; data?: { status?: string } };
                    if (!response.ok) {
                      const message = typeof payload.error === "string" ? payload.error : payload.error?.message;
                      throw new Error(message || "Square connection check failed.");
                    }
                    setNotice(payload.data?.status === "FAILED" ? "Square connection check failed. CSV export is still available." : "Square connection check finished. No live charge was sent.");
                  }).catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not test the Square connection."));
                  return;
                }
                setNotice(`${LABELS[provider.provider].title} sandbox connection is ready. No live charge was sent.`);
              }}>Test connection</button>
            </div>
          </article>
        ))}
      </div>
      <CloverPayDisplayCard storeQuery={storeQuery} role={role} onError={onError} />
    </section>
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
