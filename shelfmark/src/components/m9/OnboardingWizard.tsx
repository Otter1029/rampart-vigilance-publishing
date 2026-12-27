// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { csrfFetch } from "@/lib/csrf-fetch";
import { useState } from "react";
import { CypressBoundLogo } from "@/components/CypressBoundLogo";
import { storeWebAddressFromName } from "@/lib/store-web-address";

const STEPS = [
  "Store Profile",
  "Brand & Theme",
  "Buyback Rules Preset",
  "Sample Catalog Toggle",
  "Launch Checklist",
] as const;

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await csrfFetch(path, {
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
  viewerEmail,
  viewerName,
  onDone,
}: {
  flagshipOpen: boolean;
  canClaimFlagship: boolean;
  viewerEmail: string;
  viewerName?: string;
  onDone: () => void;
}) {
  const [phase, setPhase] = useState<"welcome" | "setup">("welcome");
  const [step, setStep] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [webAddressEdited, setWebAddressEdited] = useState(false);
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
  const previewAddress = form.slug.trim() || storeWebAddressFromName(form.display_name) || "your-store";

  const setDisplayName = (display_name: string) => {
    setForm((current) => ({
      ...current,
      display_name,
      slug: webAddressEdited ? current.slug : storeWebAddressFromName(display_name),
    }));
  };

  const next = () => {
    if (step === 0 && (!form.display_name.trim() || !form.address.trim())) {
      setError("Store name and address are required.");
      return;
    }
    if (step === 0 && form.slug.trim() && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(form.slug.trim().toLowerCase())) {
      setError("Use lowercase letters, numbers, and hyphens for the store web address.");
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

  const claimFlagship = () => {
    setBusy(true);
    setError("");
    api("/api/onboarding", { method: "POST", body: JSON.stringify({ action: "claim-flagship" }) })
      .then(onDone)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Could not claim the flagship."))
      .finally(() => setBusy(false));
  };

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">
          <CypressBoundLogo variant="light" showWordmark />
          <span>Open a bookstore in a few guided steps</span>
        </div>
      </header>
      <main>
        <section className="card onboarding-wizard">
          <p className="signed-in-as">Signed in as {viewerEmail}</p>
          {viewerName ? <p className="muted signed-in-name">{viewerName}</p> : null}

          {phase === "welcome" ? (
            <>
              <p className="eyebrow">Welcome</p>
              <h1>Choose how to open your bookstore</h1>
              <p className="muted">Confirm the signed-in account, then open The Printed Page or create a new bookstore.</p>
              {error ? <div className="banner">{error}</div> : null}
              <div className="welcome-paths">
                {claimOpen ? (
                  <article className="welcome-card welcome-card-primary">
                    <p className="eyebrow">Flagship store</p>
                    <h2>Open The Printed Page (Flagship Store)</h2>
                    <p>610 Highway 39, Unit B, Ingram, TX 78025</p>
                    <button className="btn primary" type="button" disabled={busy} onClick={claimFlagship}>
                      {busy ? "Opening…" : "Claim & Open The Printed Page"}
                    </button>
                  </article>
                ) : null}
                <article className="welcome-card">
                  <p className="eyebrow">New shop</p>
                  <h2>Create a new bookstore</h2>
                  <p>Set the store name, address, brand colors, and buyback rules in a short guided setup.</p>
                  <button className="btn" type="button" onClick={() => { setError(""); setPhase("setup"); }}>
                    Create a new bookstore
                  </button>
                </article>
              </div>
              {!canClaimFlagship ? (
                <p className="muted flagship-locked-note">The Printed Page flagship stays reserved for its authorized owners.</p>
              ) : null}
            </>
          ) : (
            <>
              <p className="eyebrow">Self-serve onboarding</p>
              <h1>Bookstore setup wizard</h1>
              <p className="muted">Step {step + 1} of 5 · {STEPS[step]}. A new shop gets its own inventory, branding, 144 buyback rules, and a 14-day trial.</p>
              <ol className="wizard-steps">
                {STEPS.map((label, index) => (
                  <li key={label} className={index === step ? "active" : index < step ? "done" : ""}>{label}</li>
                ))}
              </ol>
              {error ? <div className="banner">{error}</div> : null}

              {step === 0 ? (
                <div className="fields">
                  <label className="field">Store name<input value={form.display_name} onChange={(event) => setDisplayName(event.target.value)} /></label>
                  <label className="field">Store web address (optional)
                    <input
                      value={form.slug}
                      onChange={(event) => {
                        setWebAddressEdited(true);
                        setForm({ ...form, slug: event.target.value });
                      }}
                      placeholder="hill-country-books"
                    />
                  </label>
                  <p className="muted span web-address-preview">cypressbound.com/s/{previewAddress}</p>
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
                <button
                  className="btn"
                  type="button"
                  onClick={() => {
                    if (step === 0) {
                      setPhase("welcome");
                      return;
                    }
                    setStep((value) => value - 1);
                  }}
                >
                  Back
                </button>
                {step < STEPS.length - 1 ? <button className="btn primary" type="button" onClick={next}>Continue</button> : (
                  <button className="btn primary" type="button" disabled={busy} onClick={launch}>{busy ? "Provisioning…" : "Launch store"}</button>
                )}
              </div>
            </>
          )}
        </section>
      </main>
      <footer>© 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.</footer>
    </div>
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
