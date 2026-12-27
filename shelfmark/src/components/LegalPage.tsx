// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import type { ReactNode } from "react";
import { BRAND } from "@/lib/brand";
import { CypressBoundLogo } from "@/components/CypressBoundLogo";
import { LegalLinks } from "@/components/LegalLinks";

export function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="shell gate-shell">
      <header className="topbar">
        <div className="brand">
          <CypressBoundLogo variant="light" showWordmark />
          <span>Independent bookstore operations</span>
        </div>
      </header>
      <main className="gate-main legal-main">
        <article className="card legal-card">
          <p className="eyebrow">Rampart Vigilance Publishing LLC</p>
          <h1>{title}</h1>
          {children}
        </article>
      </main>
      <footer className="gate-footer">
        <span>{BRAND.displayName}</span>
        <LegalLinks />
      </footer>
    </div>
  );
}
