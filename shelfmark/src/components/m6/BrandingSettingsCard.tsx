// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { csrfFetch } from "@/lib/csrf-fetch";
import { useEffect, useMemo, useState } from "react";
import { evaluateThemeContrast } from "@/lib/theme-contrast";

type Branding = {
  display_name: string;
  tagline: string | null;
  primary_hex: string;
  accent_hex: string;
  surface_hex: string;
  ink_hex: string;
  white_label_tier: "STANDARD" | "PRO";
  hide_powered_by: boolean;
  receipt_footer: string | null;
  has_logo: boolean;
  logo_url: string | null;
};

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = init?.body instanceof FormData ? (init.headers ?? {}) : { "content-type": "application/json", ...(init?.headers ?? {}) };
  const response = await csrfFetch(path, { ...init, headers });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string; code?: string };
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}

export function BrandingSettingsCard({
  storeQuery,
  role,
  onChanged,
  onError,
}: {
  storeQuery: string;
  role: string;
  onChanged: () => void;
  onError: (value: string) => void;
}) {
  const [form, setForm] = useState<Branding | null>(null);
  const [notice, setNotice] = useState("");
  const canWrite = role === "OWNER" || role === "CO_OWNER_MANAGER";

  const reload = () => {
    api<{ branding: Branding }>(`/api/v1/staff/branding?${storeQuery}`)
      .then((data) => setForm(data.branding))
      .catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not load store branding."));
  };

  useEffect(() => { reload(); }, [storeQuery]); // eslint-disable-line react-hooks/exhaustive-deps

  const contrast = useMemo(() => {
    if (!form) return null;
    return evaluateThemeContrast(form);
  }, [form]);

  if (!form) return <section className="card"><h2>White-label branding</h2><p className="muted">Loading store colors…</p></section>;

  return (
    <section className="card branding-card">
      <h2>White-label branding</h2>
      <p className="muted">Set the store name, logo, and colors used on the customer portal, website embeds, receipts, share cards, and the staff header. Ink on the surface and button text must stay high-contrast and easy to read.</p>
      <div className="fields">
        <label className="field">Display name<input value={form.display_name} disabled={!canWrite} onChange={(event) => setForm({ ...form, display_name: event.target.value })} /></label>
        <label className="field">Tagline<input value={form.tagline ?? ""} disabled={!canWrite} onChange={(event) => setForm({ ...form, tagline: event.target.value })} /></label>
        <label className="field">Primary<input value={form.primary_hex} disabled={!canWrite} onChange={(event) => setForm({ ...form, primary_hex: event.target.value })} /></label>
        <label className="field">Accent<input value={form.accent_hex} disabled={!canWrite} onChange={(event) => setForm({ ...form, accent_hex: event.target.value })} /></label>
        <label className="field">Surface<input value={form.surface_hex} disabled={!canWrite} onChange={(event) => setForm({ ...form, surface_hex: event.target.value })} /></label>
        <label className="field">Ink<input value={form.ink_hex} disabled={!canWrite} onChange={(event) => setForm({ ...form, ink_hex: event.target.value })} /></label>
        <label className="field span">Receipt footer<input value={form.receipt_footer ?? ""} disabled={!canWrite} onChange={(event) => setForm({ ...form, receipt_footer: event.target.value })} /></label>
      </div>
      <div className="contrast-live" aria-live="polite">
        <p>Ink on surface: <strong>{contrast ? contrast.inkOnSurface.toFixed(2) : "—"}:1</strong> {contrast && contrast.inkOnSurface >= 4.5 ? "High-contrast readable colors" : "Needs stronger contrast"}</p>
        <p>Button text on primary: <strong>{contrast ? contrast.buttonOnPrimary.toFixed(2) : "—"}:1</strong> · auto {contrast?.buttonText === "#FFFFFF" ? "white" : "ink"} {contrast && contrast.buttonOnPrimary >= 4.5 ? "High-contrast readable colors" : "Needs stronger contrast"}</p>
        <div className="brand-swatch" style={{ background: form.surface_hex, color: form.ink_hex, borderColor: form.accent_hex }}>
          <span style={{ background: form.primary_hex, color: contrast?.buttonText || "#fff" }}>Sample button</span>
          The Printed Page preview
        </div>
      </div>
      <p className="muted">Plan: {form.white_label_tier}. STANDARD keeps the Powered by CypressBound referral pill. PRO can hide it.</p>
      <label className="field">
        <span>
          <input
            type="checkbox"
            checked={form.hide_powered_by}
            disabled={!canWrite || form.white_label_tier !== "PRO"}
            onChange={(event) => setForm({ ...form, hide_powered_by: event.target.checked })}
          /> Hide Powered by CypressBound
        </span>
      </label>
      {form.logo_url ? (
        // Logo bytes are served with a locked-down content policy.
        // eslint-disable-next-line @next/next/no-img-element
        <img className="store-logo" src={form.logo_url} alt="" referrerPolicy="no-referrer" />
      ) : <p className="muted">No store logo yet. PNG, JPEG, or WebP up to 2 MB.</p>}
      {canWrite ? (
        <div className="toolbar">
          <label className="btn upload-btn">
            Upload logo
            <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => {
              const file = event.target.files?.[0];
              if (!file) return;
              const body = new FormData();
              body.set("logo", file);
              api(`/api/v1/staff/branding/logo?${storeQuery}`, { method: "POST", body })
                .then(() => { setNotice("Logo saved."); reload(); onChanged(); })
                .catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not save that logo."));
            }} />
          </label>
          {form.has_logo ? (
            <button className="btn" type="button" onClick={() => {
              api(`/api/v1/staff/branding/logo?${storeQuery}`, { method: "DELETE" })
                .then(() => { setNotice("Logo removed."); reload(); onChanged(); })
                .catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not remove the logo."));
            }}>Remove logo</button>
          ) : null}
          <button className="btn primary" type="button" onClick={() => {
            api(`/api/v1/staff/branding?${storeQuery}`, {
              method: "PUT",
              body: JSON.stringify({
                display_name: form.display_name,
                tagline: form.tagline,
                primary_hex: form.primary_hex,
                accent_hex: form.accent_hex,
                surface_hex: form.surface_hex,
                ink_hex: form.ink_hex,
                hide_powered_by: form.hide_powered_by,
                receipt_footer: form.receipt_footer,
              }),
            }).then(() => { setNotice("Branding saved."); reload(); onChanged(); })
              .catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not save branding."));
          }}>Save branding</button>
        </div>
      ) : <p className="muted">Clerks can view branding. Owners and managers can change it.</p>}
      {notice ? <p className="banner match">{notice}</p> : null}
    </section>
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
