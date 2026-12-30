// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import Link from "next/link";
import { CypressBoundLogo } from "@/components/CypressBoundLogo";
import { DemoCrest } from "@/components/DemoCrest";
import { LegalLinks } from "@/components/LegalLinks";
import { DEMO_STORES } from "@/lib/demo-storefronts";

export const metadata = {
  title: "Notional CypressBound Demos",
  description: "Fictional bookstores built to illustrate what CypressBound can do.",
};

export default function DemosPage() {
  return (
    <div className="front-door demo-index">
      <header className="front-door-top">
        <div className="front-door-brand">
          <Link href="/" className="get-started-home"><CypressBoundLogo variant="light" showWordmark /></Link>
          <p className="front-door-kicker">Independent bookstores</p>
        </div>
        <div className="front-door-top-actions">
          <Link className="btn front-door-signin" href="/preview">Preview your own bookstore</Link>
          <Link className="btn front-door-signin" href="/get-started">Request bookstore access</Link>
        </div>
      </header>

      <main className="front-door-main">
        <section className="demo-panel">
          <p className="eyebrow">Notional CypressBound Demos</p>
          <h1>Three fictional bookstores, side by side.</h1>
          <p>
            These are notional CypressBound demos: fictional bookstores built to illustrate what CypressBound can do. They are not live shops and they do not take orders.
          </p>
          <div className="front-door-actions">
            <Link className="btn primary front-door-primary" href="/preview">Preview your own bookstore</Link>
            <Link className="btn" href="/get-started">Request bookstore access</Link>
          </div>
        </section>

        <section className="demo-compare" aria-label="Notional CypressBound Demos">
          {DEMO_STORES.map((store) => (
            <article key={store.key} className="demo-compare-card">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={store.heroImage} alt={store.heroAlt} />
              <div className="demo-compare-copy">
                <DemoCrest storeKey={store.key} name={store.name} />
                <p className="eyebrow">{store.tierLabel}</p>
                <h2>{store.name}</h2>
                <p>{store.tagline}</p>
                <p>{store.location}</p>
                <Link className="btn primary front-door-primary" href={`/demos/${store.key}`}>Visit this demo</Link>
              </div>
            </article>
          ))}
        </section>
      </main>

      <footer className="front-door-footer">
        <span>Fictional bookstores built to illustrate what CypressBound can do.</span>
        <LegalLinks />
      </footer>
    </div>
  );
}
