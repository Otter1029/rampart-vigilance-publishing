// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { csrfFetch } from "@/lib/csrf-fetch";
import { useEffect, useRef, useState } from "react";
import { mobileHardwareBridge } from "@/lib/mobile-bridge";
import { isNativeShell, NATIVE_BILLING_NOTICE } from "@/lib/native-shell";
import { printReceiptPage, ReceiptSheet } from "../m11/ReceiptModal";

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
  const [members, setMembers] = useState<Array<{ user_sub: string; display_name: string; role: string; email: string | null; signed_in: boolean }>>([]);
  const [pinForm, setPinForm] = useState({ user_sub: "", display_name: "", pin: "" });
  const [showPin, setShowPin] = useState(false);
  const [pinError, setPinError] = useState("");
  const [notice, setNotice] = useState("");
  const [testReceipt, setTestReceipt] = useState(false);
  const printOnce = useRef(false);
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
      .catch((err: unknown) => {
        const text = err instanceof Error ? err.message : "Could not load staff PINs.";
        setPinError(text);
        onError(text);
      });
    api<{ members: Array<{ user_sub: string; display_name: string; role: string; email: string | null; signed_in: boolean }>; signed_in_sub: string }>(`/api/v1/staff/memberships?${storeQuery}`)
      .then((data) => {
        setMembers(data.members);
        const preferred = data.members.find((member) => member.signed_in) ?? data.members[0];
        if (preferred) setPinForm((current) => current.user_sub ? current : { ...current, user_sub: preferred.user_sub, display_name: preferred.display_name });
      })
      .catch((err: unknown) => {
        const text = err instanceof Error ? err.message : "Could not load the store team.";
        setPinError(text);
        onError(text);
      });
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
          setTestReceipt(true);
          void mobileHardwareBridge.printReceipt({
            storeName: "The Printed Page",
            address: "610 Highway 39, Unit B, Ingram, TX 78025",
            orderRef: "TEST-PRINT",
            lines: [{ text: "Receipt printer test", align: "center" }],
            totalLabel: "Test print",
            footer: "The Printed Page",
          }).then((result) => {
            if (result.mode === "browser" && !printOnce.current) {
              printOnce.current = true;
              window.requestAnimationFrame(() => {
                window.requestAnimationFrame(() => {
                  printReceiptPage();
                  printOnce.current = false;
                });
              });
            }
            setNotice(result.mode === "escpos" ? "Test receipt sent to the printer." : "Opened the browser print dialog.");
          });
        }}>Test receipt print</button>
        <button className="btn" type="button" onClick={() => {
          void mobileHardwareBridge.openCashDrawer().then(() => setNotice("Cash drawer command sent."));
        }}>Open cash drawer</button>
      </div>
      {canManage ? (
        <>
          <h3>Staff PIN Quick-Switch</h3>
          <p className="muted">A 4 to 6 digit PIN lets clerks switch at the counter. It never replaces the signed-in store account.</p>
          {pinError ? <div className="banner" role="alert">{pinError}</div> : null}
          <div className="fields">
            <label className="field">Team member
              <select value={pinForm.user_sub} onChange={(event) => {
                const member = members.find((row) => row.user_sub === event.target.value);
                setPinForm({ ...pinForm, user_sub: event.target.value, display_name: member?.display_name || pinForm.display_name });
              }}>
                {members.map((member) => (
                  <option key={member.user_sub} value={member.user_sub}>
                    {member.display_name}{member.email ? ` · ${member.email}` : ""} · {member.role.replaceAll("_", " ")}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">PIN
              <input type={showPin ? "text" : "password"} inputMode="numeric" autoComplete="off" value={pinForm.pin} onChange={(event) => setPinForm({ ...pinForm, pin: event.target.value })} />
            </label>
          </div>
          <button className="btn" type="button" onClick={() => setShowPin((value) => !value)}>{showPin ? "Hide PIN" : "Show PIN"}</button>
          <button className="btn primary" type="button" onClick={() => {
            setPinError("");
            api(`/api/v1/staff/pins?${storeQuery}`, {
              method: "PUT",
              body: JSON.stringify(pinForm),
            }).then(() => {
              setNotice("Staff PIN saved.");
              setPinForm((current) => ({ ...current, pin: "" }));
              return api<{ pins: ClerkPin[] }>(`/api/v1/staff/pins?${storeQuery}`).then((data) => setPins(data.pins));
            }).catch((err: unknown) => {
              const text = err instanceof Error ? err.message : "Could not save the staff PIN.";
              setPinError(text);
              onError(text);
            });
          }}>Save staff PIN</button>
          {pins.length ? (
            <ul className="launch-checklist">
              {pins.map((pin) => (
                <li key={pin.user_sub}>
                  {pin.display_name} · {pin.role.replaceAll("_", " ")}{pin.locked ? " · locked" : ""}
                  {pin.locked ? (
                    <>
                      {" "}
                      <button className="btn" type="button" onClick={() => {
                        setPinError("");
                        api(`/api/v1/staff/pins?${storeQuery}`, {
                          method: "POST",
                          body: JSON.stringify({ action: "clear_lockout", user_sub: pin.user_sub }),
                        }).then(() => {
                          setNotice("PIN lock cleared.");
                          return api<{ pins: ClerkPin[] }>(`/api/v1/staff/pins?${storeQuery}`).then((data) => setPins(data.pins));
                        }).catch((err: unknown) => {
                          const text = err instanceof Error ? err.message : "Could not clear that PIN lock.";
                          setPinError(text);
                          onError(text);
                        });
                      }}>Clear lock</button>
                    </>
                  ) : null}
                </li>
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
      {testReceipt ? (
        <ReceiptSheet receipt={{
          order_ref: "TEST-PRINT",
          store_name: "The Printed Page",
          store_address: "610 Highway 39, Unit B, Ingram, TX 78025",
          created_at: new Date().toISOString(),
          subtotal_cents: 0,
          tax_cents: 0,
          total_cents: 0,
          cash_tendered_cents: 0,
          change_due_cents: 0,
          tenders: [],
          lines: [{ title: "Receipt printer test", sku: null, qty: 1, unit_price_cents: 0, line_total_cents: 0 }],
          footer: "The Printed Page",
        }} />
      ) : null}
    </section>
  );
}
