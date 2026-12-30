// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { useState } from "react";
import { BRAND } from "@/lib/brand";
import { csrfFetch } from "@/lib/csrf-fetch";
import { CypressBoundLogo } from "@/components/CypressBoundLogo";
import { LegalLinks } from "@/components/LegalLinks";

export function SignupGate({ pilotOn }: { pilotOn: boolean }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    setError("");
    try {
      const response = await csrfFetch("/api/auth/signup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, email, password, confirm, agreed }),
      });
      const data = await response.json().catch(() => ({})) as { error?: string; next?: string };
      if (!response.ok) {
        setError(data.error || "Could not create the account.");
        return;
      }
      window.location.assign(data.next || "/setup");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="shell gate-shell">
      <header className="topbar">
        <div className="brand">
          <CypressBoundLogo variant="light" showWordmark />
          <span>Independent bookstore operations</span>
        </div>
      </header>
      <main className="gate-main">
        <section className="card gate-card setup-card">
          <p className="eyebrow">Create account</p>
          <h1>Open your bookstore account</h1>
          {pilotOn ? (
            <>
              <p className="banner match" role="status">
                CypressBound is in early access for one bookstore at a time. New store sign-ups open soon.
              </p>
              <a className="btn primary gate-primary" href="/get-started">Request bookstore access</a>
              <a className="btn" href="/sign-in">Staff sign in</a>
            </>
          ) : (
            <>
              <p>Create the owner account, then add the store details.</p>
              <div className="fields">
                <label className="field span">Your name
                  <input value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" />
                </label>
                <label className="field span">Email
                  <input value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="username" />
                </label>
                <label className="field span">Password
                  <span className="password-row">
                    <input type={showPassword ? "text" : "password"} value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" />
                    <button className="btn" type="button" onClick={() => setShowPassword((value) => !value)}>{showPassword ? "Hide" : "Show"}</button>
                  </span>
                </label>
                <label className="field span">Confirm password
                  <span className="password-row">
                    <input type={showConfirm ? "text" : "password"} value={confirm} onChange={(event) => setConfirm(event.target.value)} autoComplete="new-password" />
                    <button className="btn" type="button" onClick={() => setShowConfirm((value) => !value)}>{showConfirm ? "Hide" : "Show"}</button>
                  </span>
                </label>
                <label className="field span setup-check">
                  <input type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} />
                  I agree to the <a href="/terms">terms</a> and <a href="/privacy">privacy notice</a>.
                </label>
              </div>
              {error ? <p className="field-error">{error}</p> : null}
              <div className="gate-actions">
                <button className="btn primary gate-primary" type="button" disabled={busy} onClick={() => { void submit(); }}>
                  Create account
                </button>
                <a className="btn" href="/sign-in">Staff sign in</a>
              </div>
            </>
          )}
        </section>
      </main>
      <footer className="gate-footer">
        <span>{BRAND.displayName}</span>
        <span>Independent bookstore operations</span>
        <LegalLinks />
      </footer>
    </div>
  );
}
