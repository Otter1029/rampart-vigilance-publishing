// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { csrfFetch } from "@/lib/csrf-fetch";
import { useEffect, useState } from "react";
import { mobileHardwareBridge } from "@/lib/mobile-bridge";
import { isNativeShell, NATIVE_BILLING_NOTICE } from "@/lib/native-shell";

type ClerkPin = { user_sub: string; display_name: string; role: string; locked: boolean };

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await csrfFetch(path, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
  });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}

export function MobileHardwareSettingsCard({
  storeQuery,
  role,
  storeId,
  onError,
}: {
  storeQuery: string;
  role: string;
  storeId: string;
  onError: (value: string) => void;
}) {
  const canManage = role === "OWNER" || role === "CO_OWNER_MANAGER";
  const [runtime, setRuntime] = useState("Web");
  const [tapReady, setTapReady] = useState("Checking…");
  const [pins, setPins] = useState<ClerkPin[]>([]);
  const [pinForm, setPinForm] = useState({ user_sub: "", display_name: "", pin: "" });
  const [notice, setNotice] = useState("");
  const native = isNativeShell();

  useEffect(() => {
    setRuntime(mobileHardwareBridge.runtimeLabel());
    void mobileHardwareBridge.discoverTapToPay().then((result) => {
      setTapReady(result.available ? "Ready on this companion" : result.reason || "Not ready");
    });
  }, []);

  useEffect(() => {
    if (!canManage) return;
    api<{ pins: ClerkPin[] }>(`/api/v1/staff/pins?${storeQuery}`)
      .then((data) => setPins(data.pins))
      .catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not load staff PINs."));
  }, [canManage, onError, storeQuery]);

  return (
    <section className="card mobile-hardware-card">
      <p className="eyebrow">Mobile and counter hardware</p>
      <h2>Mobile & Counter Hardware</h2>
      <p className="muted">Companion status, Tap to Pay, receipt printers, and staff PIN quick-switch for this store.</p>
      <div className="stats">
        <div className="stat"><span>Runtime</span><b>{runtime}</b></div>
        <div className="stat"><span>Tap to Pay</span><b>{tapReady}</b></div>
      </div>
      {native ? <p className="muted">{NATIVE_BILLING_NOTICE}</p> : <p className="muted">Plan changes stay on the web. In-person book sales stay on this companion.</p>}
      <div className="toolbar">
        <button className="btn" type="button" onClick={() => {
          void mobileHardwareBridge.printReceipt({
            storeName: "CypressBound",
            address: "610 Highway 39, Unit B, Ingram, TX 78025",
            orderRef: "TEST-PRINT",
            lines: [{ text: "Bluetooth receipt printer test", align: "center" }],
            totalLabel: "Test print",
            footer: "The Printed Page",
          }).then((result) => setNotice(result.mode === "escpos" ? "Test receipt sent to the printer." : "Opened the browser print dialog."));
        }}>Test receipt print</button>
        <button className="btn" type="button" onClick={() => {
          void mobileHardwareBridge.openCashDrawer().then(() => setNotice("Cash drawer command sent."));
        }}>Open cash drawer</button>
      </div>
      {canManage ? (
        <>
          <h3>Staff PIN Quick-Switch</h3>
          <p className="muted">A 4 to 6 digit PIN lets clerks switch at the counter. It never replaces the signed-in store account.</p>
          <div className="fields">
            <label className="field">Staff account
              <input value={pinForm.user_sub} onChange={(event) => setPinForm({ ...pinForm, user_sub: event.target.value })} placeholder="Signed-in account id" />
            </label>
            <label className="field">Display name
              <input value={pinForm.display_name} onChange={(event) => setPinForm({ ...pinForm, display_name: event.target.value })} />
            </label>
            <label className="field">PIN
              <input inputMode="numeric" value={pinForm.pin} onChange={(event) => setPinForm({ ...pinForm, pin: event.target.value })} />
            </label>
          </div>
          <button className="btn primary" type="button" onClick={() => {
            api(`/api/v1/staff/pins?${storeQuery}`, {
              method: "PUT",
              body: JSON.stringify(pinForm),
            }).then(() => {
              setNotice("Staff PIN saved.");
              setPinForm({ user_sub: "", display_name: "", pin: "" });
              return api<{ pins: ClerkPin[] }>(`/api/v1/staff/pins?${storeQuery}`).then((data) => setPins(data.pins));
            }).catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not save the staff PIN."));
          }}>Save staff PIN</button>
          {pins.length ? (
            <ul className="launch-checklist">
              {pins.map((pin) => (
                <li key={pin.user_sub}>{pin.display_name} · {pin.role.replaceAll("_", " ")}{pin.locked ? " · locked" : ""}</li>
              ))}
            </ul>
          ) : <p className="muted">No staff PINs yet.</p>}
        </>
      ) : null}
      <hr className="settings-divider" />
      <h3>Delete my account</h3>
      <p className="muted">Apple account rules require a self-service deletion path. Store inventory stays with the shop.</p>
      <div className="toolbar">
        <button className="btn" type="button" onClick={() => {
          csrfFetch(`/api/v1/account/delete`, {
            method: "POST",
            headers: { "content-type": "application/json", "x-store-id": storeId, "idempotency-key": crypto.randomUUID() },
            body: JSON.stringify({ confirm: true }),
          }).then(async (response) => {
            const payload = await response.json().catch(() => ({})) as { error?: { message?: string } | string };
            if (!response.ok) {
              const message = typeof payload.error === "string" ? payload.error : payload.error?.message;
              throw new Error(message || "Could not request account deletion.");
            }
            onError("Account deletion requested. The store records stay with the shop.");
          }).catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not request account deletion."));
        }}>Delete my account</button>
        <a className="btn" href="/account-deletion">Account deletion information</a>
      </div>
      {notice ? <p className="muted">{notice}</p> : null}
    </section>
  );
}
