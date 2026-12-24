// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { BRAND } from "@/lib/brand";

export function SignInGate() {
  return (
    <div className="shell gate-shell">
      <header className="topbar">
        <div className="brand">
          <strong>{BRAND.displayName}</strong>
          <span>Independent bookstore operations</span>
        </div>
      </header>
      <main className="gate-main">
        <section className="card gate-card">
          <p className="eyebrow">Welcome</p>
          <h1>Sign in to CypressBound</h1>
          <p>
            Bookstore accounts require sign-in before you can open an existing shop or create a new store.
            Use the account that belongs to your bookstore team.
          </p>
          <button className="btn primary gate-primary" type="button" onClick={() => window.location.reload()}>
            Sign in
          </button>
        </section>
      </main>
      <footer>© 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.</footer>
    </div>
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
