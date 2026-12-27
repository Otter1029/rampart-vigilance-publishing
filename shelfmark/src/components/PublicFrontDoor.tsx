// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import Link from "next/link";
import { BRAND } from "@/lib/brand";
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
        <div>
          <p className="front-door-kicker">Independent bookstores</p>
          <strong>{BRAND.displayName}</strong>
        </div>
        <a className="btn front-door-signin" href="/sign-in">Staff sign in</a>
      </header>

      <main className="front-door-main">
        <section className="front-door-hero">
          <p className="eyebrow">A calm desk for the shop floor</p>
          <h1>Run the bookstore from one warm, simple place.</h1>
          <p className="front-door-lead">
            CypressBound helps an independent bookstore keep inventory straight, buy used books, ring the counter, receive wholesale boxes, follow special orders, and write to readers.
          </p>
          <div className="front-door-actions">
            {pilotOn ? null : <a className="btn primary front-door-primary" href="/signup">Open your bookstore account</a>}
            <a className={pilotOn ? "btn primary front-door-primary" : "btn front-door-primary"} href="/sign-in">Staff sign in</a>
            <Link className="btn" href="/s/the-printed-page-ingram/about">See live bookstore example</Link>
          </div>
          {pilotOn ? (
            <p className="front-door-note">
              CypressBound is in early access for one bookstore at a time. If you already have a staff account, sign in. New store sign-ups are paused for now.
            </p>
          ) : (
            <p className="front-door-note">
              Open a bookstore account, then choose the founder plan at $49 a month or $499 a year. This page does not charge a card.
            </p>
          )}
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
        <span>{BRAND.displayName}</span>
        <span>Independent bookstore operations</span>
        <LegalLinks />
      </footer>
    </div>
  );
}
