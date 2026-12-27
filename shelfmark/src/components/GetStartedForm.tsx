// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { useState } from "react";
import Link from "next/link";
import { CypressBoundLogo } from "@/components/CypressBoundLogo";
import { LegalLinks } from "@/components/LegalLinks";
import { csrfFetch } from "@/lib/csrf-fetch";

const TITLE_COUNTS = ["Under 2,500", "2,500–10,000", "10,000–25,000", "25,000+", "Custom"];

export type GetStartedInitial = {
  store_name: string;
  city_state: string;
  website_socials: string;
  plan_interest: "$49/mo" | "$499/yr";
  notes: string;
  branding_services: boolean;
};

export function GetStartedForm({ initial }: { initial?: GetStartedInitial }) {
  const [plan, setPlan] = useState(initial?.plan_interest || "$49/mo");
  const [storeName, setStoreName] = useState(initial?.store_name || "");
  const [cityState, setCityState] = useState(initial?.city_state || "");
  const [websiteSocials, setWebsiteSocials] = useState(initial?.website_socials || "");
  const [notes, setNotes] = useState(initial?.notes || "");
  const [branding, setBranding] = useState(Boolean(initial?.branding_services));
  const [titleChoice, setTitleChoice] = useState("Under 2,500");
  const [customCount, setCustomCount] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [refId, setRefId] = useState("");

  async function submit(form: HTMLFormElement) {
    setBusy(true);
    setError("");
    const data = new FormData(form);
    const approx = titleChoice === "Custom" ? customCount.trim() : titleChoice;
    try {
      const response = await csrfFetch("/api/public/store-leads", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          store_name: String(data.get("store_name") || ""),
          owner_contact_name: String(data.get("owner_contact_name") || ""),
          email: String(data.get("email") || ""),
          phone: String(data.get("phone") || ""),
          city_state: String(data.get("city_state") || ""),
          website_socials: String(data.get("website_socials") || ""),
          current_pos_inventory: String(data.get("current_pos_inventory") || ""),
          approx_title_count: approx,
          plan_interest: plan,
          notes,
          branding_services: branding,
          website_hp: String(data.get("website_hp") || ""),
        }),
      });
      const body = await response.json().catch(() => ({})) as { ok?: boolean; ref_id?: string; error?: string };
      if (!response.ok || !body.ok) {
        setError(body.error || "Could not send the sign-up. Try again.");
        return;
      }
      setRefId(body.ref_id || "received");
    } catch {
      setError("Could not send the sign-up. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="front-door get-started">
      <header className="front-door-top">
        <div className="front-door-brand">
          <Link href="/" className="get-started-home"><CypressBoundLogo variant="light" showWordmark /></Link>
          <p className="front-door-kicker">Independent bookstores</p>
        </div>
        <div className="front-door-top-actions">
          <Link className="btn front-door-signin" href="/demos">See demo bookstores</Link>
          <Link className="btn front-door-signin" href="/preview">Preview your store</Link>
          <a className="btn front-door-signin" href="/sign-in">Staff sign in</a>
        </div>
      </header>

      <section className="front-door-hero get-started-hero">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="front-door-hero-photo" src="/images/cypressbound-hero-banner.jpg" alt="Independent bookstore with tall shelves, a wooden browsing table, and a potted plant" />
        <div className="front-door-hero-scrim">
          <p className="eyebrow">Interested bookstore sign-up</p>
          <h1>Tell us about your bookstore.</h1>
          <p className="front-door-lead">
            Share a few details and we will follow up about CypressBound. Founder pricing is $49 a month or $499 a year. This page does not charge a card.
          </p>
        </div>
      </section>

      <main className="front-door-main">
        <section className="get-started-card" aria-labelledby="get-started-heading">
          {refId ? (
            <div className="get-started-confirm" role="status">
              <p className="eyebrow">Sign-up received</p>
              <h2 id="get-started-heading">Thank you. We have your bookstore note.</h2>
              <p>Your reference is <strong>{refId}</strong>. Keep it if you write back.</p>
              <Link className="btn primary front-door-primary" href="/">Back to CypressBound</Link>
            </div>
          ) : (
            <>
              <p className="eyebrow">Bookstore details</p>
              <h2 id="get-started-heading">Request bookstore access</h2>
              <form className="get-started-form" onSubmit={(event) => {
                event.preventDefault();
                void submit(event.currentTarget);
              }}>
                <label className="field">Store name
                  <input name="store_name" required autoComplete="organization" value={storeName} onChange={(event) => setStoreName(event.target.value)} />
                </label>
                <label className="field">Owner / contact name
                  <input name="owner_contact_name" required autoComplete="name" />
                </label>
                <label className="field">Email
                  <input name="email" type="email" required autoComplete="email" />
                </label>
                <label className="field">Phone
                  <input name="phone" type="tel" autoComplete="tel" />
                </label>
                <label className="field">City / State
                  <input name="city_state" autoComplete="address-level2" value={cityState} onChange={(event) => setCityState(event.target.value)} />
                </label>
                <label className="field">Website / Socials
                  <input name="website_socials" value={websiteSocials} onChange={(event) => setWebsiteSocials(event.target.value)} />
                </label>
                <label className="field span">Current POS / Inventory System
                  <input name="current_pos_inventory" placeholder="Square, Clover, spreadsheets, or another system" />
                </label>
                <label className="field">Approx. title count
                  <select value={titleChoice} onChange={(event) => setTitleChoice(event.target.value)}>
                    {TITLE_COUNTS.map((choice) => <option key={choice} value={choice}>{choice}</option>)}
                  </select>
                </label>
                {titleChoice === "Custom" ? (
                  <label className="field">Custom title count
                    <input value={customCount} onChange={(event) => setCustomCount(event.target.value)} />
                  </label>
                ) : null}
                <fieldset className="get-started-plan">
                  <legend>Plan interest</legend>
                  <label><input type="radio" name="plan_interest" checked={plan === "$49/mo"} onChange={() => setPlan("$49/mo")} /> $49 a month</label>
                  <label><input type="radio" name="plan_interest" checked={plan === "$499/yr"} onChange={() => setPlan("$499/yr")} /> $499 a year</label>
                </fieldset>
                <label className="field span">Notes
                  <textarea name="notes" rows={4} value={notes} onChange={(event) => setNotes(event.target.value)} />
                </label>
                <label className="get-started-branding span">
                  <input type="checkbox" checked={branding} onChange={(event) => setBranding(event.target.checked)} />
                  <span>
                    Interested in RVP Branding &amp; Storefront Design Services
                    <small>Logo refresh, brand palette, storefront banners, and custom setup — fulfilled by Rampart Vigilance Publishing LLC</small>
                  </span>
                </label>
                <label className="get-started-hp" aria-hidden="true">
                  Website
                  <input name="website_hp" tabIndex={-1} autoComplete="off" />
                </label>
                {error ? <p className="field-error" role="alert">{error}</p> : null}
                <button className="btn primary front-door-primary" type="submit" disabled={busy}>
                  {busy ? "Sending…" : "Send bookstore sign-up"}
                </button>
              </form>
            </>
          )}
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
