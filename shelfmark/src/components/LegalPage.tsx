// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import type { ReactNode } from "react";
import { BRAND } from "@/lib/brand";
import { CypressBoundLogo } from "@/components/CypressBoundLogo";
import { LegalLinks } from "@/components/LegalLinks";

export function LegalPage({
  title,
  canonicalHref,
  canonicalLabel,
  children,
}: {
  title: string;
  canonicalHref: string;
  canonicalLabel: string;
  children: ReactNode;
}) {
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
          <p>Effective date: December 27, 2026</p>
          <p>
            CypressBound, a SaaS Division of Rampart Vigilance Publishing LLC (&quot;RVP LLC&quot;), a Texas limited liability company (TX SOS File #805847716)
          </p>
          <p>610 Highway 39, Unit B, Ingram, TX 78025</p>
          <p>Registered Agent: Registered Agents Inc., 5900 Balcones Dr Ste 100, Austin, TX 78731</p>
          <p>
            Contact: <a href="mailto:support@cypressbound.com">support@cypressbound.com</a>
            {" · "}
            <a href="mailto:info@cypressbound.com">info@cypressbound.com</a>
            {" · "}
            (210) 452-5413
          </p>
          <p>
            <a href="/terms">Terms of Service</a>
            {" · "}
            <a href="/privacy">Privacy Policy</a>
            {" · "}
            <a href="/refunds">Cancellation &amp; Refund Policy</a>
            {" · "}
            <a href={canonicalHref}>{canonicalLabel}</a>
          </p>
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
