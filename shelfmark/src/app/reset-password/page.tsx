// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { useEffect, useState } from "react";
import { BRAND } from "@/lib/brand";
import { csrfFetch } from "@/lib/csrf-fetch";
import { CypressBoundLogo } from "@/components/CypressBoundLogo";

export default function ResetPasswordPage() {
  const [token, setToken] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    setToken(new URLSearchParams(window.location.search).get("token") ?? "");
  }, []);

  async function submit() {
    setError("");
    setMessage("");
    const response = await csrfFetch("/api/auth/reset-password", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token, password }),
    });
    const data = await response.json().catch(() => ({})) as { error?: string };
    if (!response.ok) {
      setError(data.error || "That reset link is no longer valid. Ask for a new one.");
      return;
    }
    setMessage("Password saved. You can sign in now.");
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
          <p className="eyebrow">Staff account</p>
          <h1>Set your password</h1>
          <p>Choose a password with at least 10 characters. This link works once.</p>
          <label className="field span">New password
            <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" />
          </label>
          {error ? <p className="field-error">{error}</p> : null}
          {message ? <p className="banner match" role="status">{message}</p> : null}
          <button className="btn primary gate-primary" type="button" onClick={() => { void submit(); }}>Save password</button>
        </section>
      </main>
      <footer className="gate-footer">
        <span>{BRAND.displayName}</span>
        <span>Independent bookstore operations</span>
      </footer>
    </div>
  );
}
