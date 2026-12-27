// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import Link from "next/link";
import { DemoCatalog } from "@/components/DemoCatalog";
import { DemoCrest } from "@/components/DemoCrest";
import { DemoSpecialOrder } from "@/components/DemoSpecialOrder";
import { DemoTradeIn } from "@/components/DemoTradeIn";
import { LegalLinks } from "@/components/LegalLinks";
import { demoTierRank, type DemoStorefront as DemoStore } from "@/lib/demo-storefronts";

export function DemoRibbon({ tierLabel }: { tierLabel: string }) {
  return (
    <div className="demo-ribbon" role="status">
      <p>Notional CypressBound Demo · {tierLabel}</p>
      <div className="demo-ribbon-links">
        <Link href="/preview">Preview your store</Link>
        <Link href="/get-started">Request bookstore access</Link>
      </div>
    </div>
  );
}

export function DemoStorefront({ store }: { store: DemoStore }) {
  const rank = demoTierRank(store.tier);
  return (
    <div className="front-door demo-store">
      <DemoRibbon tierLabel={store.tierLabel} />
      <header className="front-door-top">
        <div className="demo-brand">
          <DemoCrest storeKey={store.key} name={store.name} />
          <div>
            <p className="front-door-kicker">Notional CypressBound Demo</p>
            <strong>{store.name}</strong>
          </div>
        </div>
        <Link className="btn front-door-signin" href="/demos">All demo bookstores</Link>
      </header>

      <section className="front-door-hero demo-hero">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="front-door-hero-photo" src={store.heroImage} alt={store.heroAlt} />
        <div className="front-door-hero-scrim">
          <p className="eyebrow">{store.tierLabel}</p>
          <h1>{store.name}</h1>
          <p className="front-door-lead">{store.tagline}</p>
        </div>
      </section>

      <main className="front-door-main">
        <section className="demo-panel" aria-labelledby="demo-visit-heading">
          <p className="eyebrow">Visit</p>
          <h2 id="demo-visit-heading">Hours and location</h2>
          <p>{store.location}</p>
          <p>{store.hours}</p>
          <p>{store.phone}</p>
        </section>

        <DemoCatalog />

        <section className="demo-panel" aria-labelledby="demo-picks-heading">
          <p className="eyebrow">Neighborhood staff picks</p>
          <h2 id="demo-picks-heading">Handwritten favorites</h2>
          <div className="demo-pick-grid">
            {store.picks.map((pick) => (
              <article key={pick.title} className="front-door-card">
                <h3>{pick.title}</h3>
                <p>{pick.note}</p>
              </article>
            ))}
          </div>
        </section>

        {rank >= 2 ? (
          <>
            <DemoTradeIn />
            <DemoSpecialOrder />
            <section className="demo-panel" aria-labelledby="demo-collections-heading">
              <p className="eyebrow">Staff pick collections</p>
              <h2 id="demo-collections-heading">Curated shelves</h2>
              <div className="demo-pick-grid">
                {store.collections.map((collection) => (
                  <article key={collection.name} className="front-door-card">
                    <h3>{collection.name}</h3>
                    <p>{collection.titles.join(" · ")}</p>
                  </article>
                ))}
              </div>
            </section>
          </>
        ) : null}

        {rank >= 3 ? (
          <>
            <section className="demo-panel" aria-labelledby="demo-events-heading">
              <p className="eyebrow">Community events and author nights</p>
              <h2 id="demo-events-heading">This week at the commons</h2>
              <div className="demo-pick-grid">
                {store.events.map((event) => (
                  <article key={event.name} className="front-door-card">
                    <h3>{event.name}</h3>
                    <p>{event.when}</p>
                    <p>{event.detail}</p>
                  </article>
                ))}
              </div>
            </section>
            {store.club ? (
              <section className="demo-panel" aria-labelledby="demo-club-heading">
                <p className="eyebrow">Reading club spotlight</p>
                <h2 id="demo-club-heading">{store.club.name}</h2>
                <p>{store.club.detail}</p>
              </section>
            ) : null}
            {store.lounge ? (
              <section className="demo-panel" aria-labelledby="demo-lounge-heading">
                <p className="eyebrow">Coffee and reading lounge</p>
                <h2 id="demo-lounge-heading">{store.lounge.name}</h2>
                <p>{store.lounge.detail}</p>
              </section>
            ) : null}
          </>
        ) : null}
      </main>

      <footer className="front-door-footer">
        <span>Fictional bookstore built to illustrate what CypressBound can do.</span>
        <LegalLinks />
      </footer>
    </div>
  );
}
