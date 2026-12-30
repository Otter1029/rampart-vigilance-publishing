// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { csrfFetch } from "@/lib/csrf-fetch";
import { useEffect, useState } from "react";

type Device = {
  id: string;
  device_label: string;
  merchant_id: string;
  device_serial: string;
  environment: "SANDBOX" | "PRODUCTION";
  token_hint: string;
  status: "ACTIVE" | "DISCONNECTED";
  last_ping_at: string | null;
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

export function CloverPayDisplayCard({ storeQuery, role, onError }: { storeQuery: string; role: string; onError: (value: string) => void }) {
  const canManage = role === "OWNER" || role === "CO_OWNER_MANAGER";
  const [devices, setDevices] = useState<Device[]>([]);
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState({
    device_label: "Counter display",
    merchant_id: "",
    device_serial: "",
    api_token: "",
    environment: "SANDBOX" as "SANDBOX" | "PRODUCTION",
  });

  async function load() {
    const data = await api<{ devices: Device[] }>(`/api/v1/staff/payments/clover?${storeQuery}`);
    setDevices(data.devices);
  }

  useEffect(() => {
    if (!canManage) return;
    void load().catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not load Clover devices."));
    // load closes over storeQuery.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canManage, onError, storeQuery]);

  if (!canManage) return null;

  const active = devices.find((device) => device.status === "ACTIVE");

  return (
    <article className="card provider-card clover-card">
      <p className="eyebrow">Clover REST Pay Display</p>
      <h3>Clover REST Pay Display</h3>
      <p className="muted">Pair the counter display with this store. The API token stays on the server and is never shown back in full.</p>
      <p>
        Status{" "}
        <span className={`pill ${active ? "pill-received" : "pill-submitted"}`}>
          {active ? "Active" : "Not paired"}
        </span>
      </p>
      <div className="fields">
        <label className="field">Device label
          <input value={form.device_label} onChange={(event) => setForm({ ...form, device_label: event.target.value })} />
        </label>
        <label className="field">Merchant ID
          <input value={form.merchant_id} onChange={(event) => setForm({ ...form, merchant_id: event.target.value })} />
        </label>
        <label className="field">Device serial
          <input value={form.device_serial} onChange={(event) => setForm({ ...form, device_serial: event.target.value })} />
        </label>
        <label className="field">API token
          <input
            type="password"
            value={form.api_token}
            onChange={(event) => setForm({ ...form, api_token: event.target.value })}
            placeholder={active?.token_hint ? `Saved token ending ${active.token_hint}` : "Paste token to pair"}
          />
        </label>
        <label className="field">Environment
          <select value={form.environment} onChange={(event) => setForm({ ...form, environment: event.target.value as "SANDBOX" | "PRODUCTION" })}>
            <option value="SANDBOX">Sandbox</option>
            <option value="PRODUCTION">Production</option>
          </select>
        </label>
      </div>
      <div className="toolbar">
        <button className="btn primary" type="button" onClick={() => {
          api(`/api/v1/staff/payments/clover?${storeQuery}`, {
            method: "PUT",
            body: JSON.stringify(form),
          }).then(() => {
            setForm((current) => ({ ...current, api_token: "" }));
            setNotice("Clover device saved in sandbox mode.");
            return load();
          }).catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not save the Clover device."));
        }}>Save device</button>
        <button className="btn" type="button" onClick={() => {
          api<{ ok: boolean }>(`/api/v1/staff/payments/clover?${storeQuery}`, {
            method: "POST",
            body: JSON.stringify({ action: "ping" }),
          }).then(() => {
            setNotice("Clover device ping succeeded. No live charge was sent.");
            return load();
          }).catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not ping the Clover device."));
        }}>Test device ping</button>
      </div>
      {notice ? <p className="muted">{notice}</p> : null}
      {active?.last_ping_at ? <p className="muted">Last ping {active.last_ping_at}</p> : null}
    </article>
  );
}
