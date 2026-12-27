// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import Link from "next/link";
import { CypressBoundLogo } from "@/components/CypressBoundLogo";
import { LegalLinks } from "@/components/LegalLinks";

const HIGHLIGHTS = [
  {
    title: "Inventory and barcode scanning",
    body: "Look up a title, scan a barcode, and see what is on the shelf before a customer asks.",
  },
  {
    title: "Used-book trade-ins",
    body: "Take used books at the counter, price them fairly, and put store credit or cash on the ticket.",
  },
  {
    title: "Square and Clover counter checkout",
    body: "Ring the sale on the counter you already use, then keep the bookstore record in one place.",
  },
  {
    title: "Ingram wholesale and box receiving",
    body: "Order from Ingram, receive the boxes, and put the new stock on the shelf without a second spreadsheet.",
  },
  {
    title: "Special orders",
    body: "Write down a customer request, follow it until the book arrives, and let them know when it is ready.",
  },
  {
    title: "Customer newsletters",
    body: "Keep a reader list and send a note when the store has news worth sharing.",
  },
];

export function PublicFrontDoor({ pilotOn }: { pilotOn: boolean }) {
  return (
    <div className="front-door">
      <header className="front-door-top">
        <div className="front-door-brand">
          <CypressBoundLogo variant="light" showWordmark />
          <p className="front-door-kicker">Independent bookstores</p>
        </div>
        <div className="front-door-top-actions">
          <Link className="btn front-door-signin" href="/get-started">Request bookstore access</Link>
          <a className="btn front-door-signin" href="/sign-in">Staff sign in</a>
        </div>
      </header>

      <section className="front-door-hero">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="front-door-hero-photo" src="/images/cypressbound-hero-banner.jpg" alt="Independent bookstore with tall shelves, a wooden browsing table, and a potted plant" />
        <div className="front-door-hero-scrim">
          <p className="eyebrow">A calm desk for the shop floor</p>
          <h1>Run the bookstore from one warm, simple place.</h1>
          <p className="front-door-lead">
            CypressBound helps an independent bookstore keep inventory straight, buy used books, ring the counter, receive wholesale boxes, follow special orders, and write to readers.
          </p>
          <div className="front-door-actions">
            <Link className="btn primary front-door-primary" href="/get-started">Request bookstore access</Link>
            {pilotOn ? null : <a className="btn front-door-hero-link" href="/signup">Open your bookstore account</a>}
            <a className="btn front-door-hero-link" href="/sign-in">Staff sign in</a>
            <Link className="btn front-door-hero-link" href="/s/the-printed-page-ingram/about">See live bookstore example</Link>
          </div>
          {pilotOn ? (
            <p className="front-door-note">
              CypressBound is in early access for one bookstore at a time. If you already have a staff account, sign in. Interested bookstores can <Link href="/get-started">request bookstore access</Link> now.
            </p>
          ) : (
            <p className="front-door-note">
              Request bookstore access, or open a bookstore account, then choose the founder plan at $49 a month or $499 a year. This page does not charge a card.
            </p>
          )}
          <p className="front-door-quiet-links">
            <Link href="/demos">See demo bookstores</Link>
            <Link href="/preview">Preview your store</Link>
          </p>
        </div>
      </section>

      <main className="front-door-main">
        <section className="front-door-flagship" aria-labelledby="flagship-heading">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="front-door-flagship-photo" src="/images/tpp-flagship-card.jpg" alt="Bookstore shelves and display tables at The Printed Page in Ingram, Texas" />
          <div className="front-door-flagship-copy">
            <p className="eyebrow">Live Flagship Bookstore</p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="front-door-flagship-logo" src="/images/tpp-logo-white.png" alt="The Printed Page" />
            <h2 id="flagship-heading">The Printed Page — Ingram, TX</h2>
            <p>Walk through a live bookstore page, then come back to open your own shop.</p>
            <div className="front-door-actions">
              <Link className="btn primary front-door-primary" href="/s/the-printed-page-ingram">Visit the storefront</Link>
              <Link className="btn" href="/s/the-printed-page-ingram/about">Read the store story</Link>
            </div>
          </div>
        </section>

        <section className="front-door-grid" aria-label="What CypressBound does">
          {HIGHLIGHTS.map((item) => (
            <article key={item.title} className="front-door-card">
              <h2>{item.title}</h2>
              <p>{item.body}</p>
            </article>
          ))}
        </section>

        <section className="front-door-pricing" aria-labelledby="founder-pricing">
          <p className="eyebrow">Founder pricing</p>
          <h2 id="founder-pricing">$49 a month or $499 a year</h2>
          <p>
            This is the founder rate for early independent bookstores. The yearly plan is $499. No other paid plan is offered here, and this page does not charge a card.
          </p>
        </section>
      </main>

      <footer className="front-door-footer">
        <CypressBoundLogo variant="dark" showWordmark />
        <span>Independent bookstore operations</span>
        <LegalLinks />
      </footer>
    </div>
  );
}
