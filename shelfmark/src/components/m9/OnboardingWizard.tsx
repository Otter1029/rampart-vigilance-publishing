// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { useState } from "react";
import { BRAND } from "@/lib/brand";

const STEPS = [
  "Store Profile",
  "Brand & Theme",
  "Buyback Rules Preset",
  "Sample Catalog Toggle",
  "Launch Checklist",
] as const;

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
  });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}

export function OnboardingWizard({
  flagshipOpen,
  canClaimFlagship,
  onDone,
}: {
  flagshipOpen: boolean;
  canClaimFlagship: boolean;
  onDone: () => void;
}) {
  const [step, setStep] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    display_name: "",
    slug: "",
    address: "",
    tagline: "",
    primary_hex: "#173B2D",
    accent_hex: "#C59B27",
    surface_hex: "#F6F2E8",
    ink_hex: "#18221D",
    buyback_preset: "DEFAULT_144",
    sample_catalog: true,
  });
  const claimOpen = flagshipOpen && canClaimFlagship;

  const next = () => {
    if (step === 0 && (!form.display_name.trim() || !/^[a-z0-9-]+$/.test(form.slug.trim()) || !form.address.trim())) {
      setError("Store name, slug, and address are required.");
      return;
    }
    setError("");
    setStep((value) => Math.min(value + 1, STEPS.length - 1));
  };

  const launch = () => {
    setBusy(true);
    setError("");
    api("/api/onboarding", {
      method: "POST",
      body: JSON.stringify({
        action: "provision",
        ...form,
        slug: form.slug.trim().toLowerCase(),
      }),
    })
      .then(onDone)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Could not create the store."))
      .finally(() => setBusy(false));
  };

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">
          <strong>{BRAND.displayName}</strong>
          <span>Open a bookstore tenant in about five minutes</span>
        </div>
      </header>
      <main>
        <section className="card onboarding-wizard">
          <p className="eyebrow">Self-serve onboarding</p>
          <h1>Bookstore setup wizard</h1>
          <p className="muted">Step {step + 1} of 5 · {STEPS[step]}. A new shop gets its own inventory, branding, 144 buyback rules, and a 14-day trial.</p>
          <ol className="wizard-steps">
            {STEPS.map((label, index) => (
              <li key={label} className={index === step ? "active" : index < step ? "done" : ""}>{label}</li>
            ))}
          </ol>
          {error ? <div className="banner">{error}</div> : null}
          {claimOpen ? (
            <button className="btn primary" type="button" onClick={() => {
              api("/api/onboarding", { method: "POST", body: JSON.stringify({ action: "claim-flagship" }) })
                .then(onDone)
                .catch((err: unknown) => setError(err instanceof Error ? err.message : "Could not claim the flagship."));
            }}>Claim The Printed Page</button>
          ) : (
            <p className="muted">You can create your own bookstore. The Printed Page flagship stays locked to its authorized owners.</p>
          )}

          {step === 0 ? (
            <div className="fields">
              <label className="field">Store name<input value={form.display_name} onChange={(event) => setForm({ ...form, display_name: event.target.value })} /></label>
              <label className="field">Slug<input value={form.slug} onChange={(event) => setForm({ ...form, slug: event.target.value })} placeholder="hill-country-books" /></label>
              <label className="field span">Address<input value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} /></label>
            </div>
          ) : null}

          {step === 1 ? (
            <div className="fields">
              <label className="field span">Tagline<input value={form.tagline} onChange={(event) => setForm({ ...form, tagline: event.target.value })} placeholder="Independent bookstore" /></label>
              <label className="field">Primary<input value={form.primary_hex} onChange={(event) => setForm({ ...form, primary_hex: event.target.value })} /></label>
              <label className="field">Accent<input value={form.accent_hex} onChange={(event) => setForm({ ...form, accent_hex: event.target.value })} /></label>
              <label className="field">Surface<input value={form.surface_hex} onChange={(event) => setForm({ ...form, surface_hex: event.target.value })} /></label>
              <label className="field">Ink<input value={form.ink_hex} onChange={(event) => setForm({ ...form, ink_hex: event.target.value })} /></label>
            </div>
          ) : null}

          {step === 2 ? (
            <div>
              <p>The default Printed Page matrix loads all 144 category, grade, and price-band rules. You can tune offers later from the trade-in desk.</p>
              <label className="field">
                Buyback preset
                <select value={form.buyback_preset} onChange={(event) => setForm({ ...form, buyback_preset: event.target.value })}>
                  <option value="DEFAULT_144">Default 144 buyback rules</option>
                </select>
              </label>
            </div>
          ) : null}

          {step === 3 ? (
            <label className="field">
              <span>
                <input
                  type="checkbox"
                  checked={form.sample_catalog}
                  onChange={(event) => setForm({ ...form, sample_catalog: event.target.checked })}
                /> Load a labeled sample catalog so the floor is ready to try
              </span>
            </label>
          ) : null}

          {step === 4 ? (
            <ul className="launch-checklist">
              <li>Store profile saved for {form.display_name || "your shop"}</li>
              <li>Brand colors {form.primary_hex} / {form.accent_hex}</li>
              <li>144 default buyback rules</li>
              <li>{form.sample_catalog ? "Sample catalog on" : "Sample catalog off"}</li>
              <li>14-day TRIAL with STANDARD entitlements until launch billing</li>
            </ul>
          ) : null}

          <div className="toolbar" style={{ marginTop: 16 }}>
            {step > 0 ? <button className="btn" type="button" onClick={() => setStep((value) => value - 1)}>Back</button> : null}
            {step < STEPS.length - 1 ? <button className="btn primary" type="button" onClick={next}>Continue</button> : (
              <button className="btn primary" type="button" disabled={busy} onClick={launch}>{busy ? "Provisioning…" : "Launch store"}</button>
            )}
          </div>
        </section>
      </main>
      <footer>© 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.</footer>
    </div>
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
