// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { useState } from "react";
import { BRAND } from "@/lib/brand";
import { csrfFetch } from "@/lib/csrf-fetch";
import { CypressBoundLogo } from "@/components/CypressBoundLogo";
import { LegalLinks } from "@/components/LegalLinks";

export function SignInGate() {
  const [mode, setMode] = useState<"signin" | "forgot">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (mode === "forgot") {
        const response = await csrfFetch("/api/auth/forgot-password", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email }),
        });
        const data = await response.json().catch(() => ({})) as { error?: string; message?: string };
        if (!response.ok) {
          setError(data.error || "Could not send a reset link.");
          return;
        }
        setMessage(data.message || "Ask your store owner or manager to reset your password.");
        return;
      }
      const response = await csrfFetch("/api/auth/sign-in", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) {
        setError(data.error || "That email or password did not match.");
        return;
      }
      window.location.assign("/");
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
        <section className="card gate-card">
          <p className="eyebrow">{mode === "forgot" ? "Account help" : "Welcome"}</p>
          <h1>{mode === "forgot" ? "Forgot password?" : "Sign in to CypressBound"}</h1>
          <p>
            {mode === "forgot"
              ? "Enter the staff email for this store. If email is not set up, ask your store owner or manager to reset your password."
              : "Use the email and password for your bookstore staff account."}
          </p>
          <div className="fields">
            <label className="field span">Email
              <input value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="username" />
            </label>
            {mode === "signin" ? (
              <label className="field span">Password
                <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" />
              </label>
            ) : null}
          </div>
          {error ? <p className="field-error">{error}</p> : null}
          {message ? <p className="banner match" role="status">{message}</p> : null}
          <div className="gate-actions">
            <button className="btn primary gate-primary" type="button" disabled={busy} onClick={() => { void submit(); }}>
              {mode === "forgot" ? "Ask for a reset" : "Sign in"}
            </button>
            <button className="btn" type="button" onClick={() => { setMode(mode === "forgot" ? "signin" : "forgot"); setError(""); setMessage(""); setEmail(""); setPassword(""); }}>
              {mode === "forgot" ? "Back to sign in" : "Forgot password?"}
            </button>
            {mode === "signin" ? <a className="btn" href="/signup">Create a store account</a> : null}
          </div>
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
