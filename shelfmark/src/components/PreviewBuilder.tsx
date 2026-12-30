// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { CypressBoundLogo } from "@/components/CypressBoundLogo";
import { MonogramCrest } from "@/components/DemoCrest";
import { LegalLinks } from "@/components/LegalLinks";
import { csrfFetch } from "@/lib/csrf-fetch";

const DEFAULT_HERO = "/images/cypressbound-hero-banner.jpg";
const BANNERS = [
  { src: "/images/demo-kestrelbend-banner.jpg", label: "Neighborhood shelves" },
  { src: "/images/demo-marlowpine-banner.jpg", label: "Hardcover room" },
  { src: "/images/demo-briarhollow-banner.jpg", label: "Reading lounge" },
];

type ViewMode = "side" | "standard" | "upgraded";

function socialLabel(href: string): string {
  try {
    const host = new URL(href).hostname.replace(/^www\./i, "").toLowerCase();
    if (host === "facebook.com" || host.endsWith(".facebook.com")) return "Facebook";
    if (host === "x.com" || host.endsWith(".x.com") || host === "twitter.com" || host.endsWith(".twitter.com")) return "X";
    if (host === "instagram.com" || host.endsWith(".instagram.com")) return "Instagram";
    if (host === "linkedin.com" || host.endsWith(".linkedin.com")) return "LinkedIn";
    if (host === "youtube.com" || host.endsWith(".youtube.com") || host === "youtu.be") return "YouTube";
    if (host === "tiktok.com" || host.endsWith(".tiktok.com")) return "TikTok";
    return host;
  } catch {
    return "Website";
  }
}

function StorePreview({
  kind,
  name,
  cityState,
  tagline,
  logoSrc,
  heroSrc,
  themeColor,
  hours,
  socials,
  onLogoError,
  onHeroError,
}: {
  kind: "standard" | "upgraded";
  name: string;
  cityState: string;
  tagline: string;
  logoSrc: string;
  heroSrc: string;
  themeColor: string;
  hours: string;
  socials: string[];
  onLogoError: () => void;
  onHeroError: () => void;
}) {
  const title = name.trim() || "Your bookstore";
  const accent = kind === "upgraded" && /^#[0-9a-f]{3,8}$/i.test(themeColor) ? themeColor : "#C59B27";
  return (
    <article className={`preview-store preview-store-${kind}`} style={{ borderColor: accent }}>
      <div className="preview-store-hero">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={heroSrc || DEFAULT_HERO} alt="" onError={onHeroError} />
        <div className="preview-store-scrim">
          <p className="eyebrow">{kind === "upgraded" ? "Upgraded (Premium)" : "Standard (Normal)"}</p>
          <div className="preview-store-brand">
            {logoSrc ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img className="preview-store-logo object-contain" src={logoSrc} alt="" onError={onLogoError} />
            ) : (
              <MonogramCrest name={title} />
            )}
            <div>
              <h2>{title}</h2>
              <p>{tagline.trim() || "A warm neighborhood bookstore."}</p>
            </div>
          </div>
        </div>
      </div>
      <div className="preview-store-body">
        <p>{cityState.trim() || "City, State"}</p>
        {kind === "upgraded" ? (
          <>
            <p>{hours.trim() || "Hours appear here when the shop shares them."}</p>
            {socials.length ? (
              <ul className="preview-socials">
                {socials.map((href) => (
                  <li key={href}><a href={href} rel="noreferrer">{socialLabel(href)}</a></li>
                ))}
              </ul>
            ) : (
              <p>Staff picks, trade-ins, and special orders sit on the upgraded storefront.</p>
            )}
          </>
        ) : (
          <p>Visit details, a sample catalog, and handwritten picks.</p>
        )}
      </div>
    </article>
  );
}

export function PreviewBuilder() {
  const [name, setName] = useState("");
  const [cityState, setCityState] = useState("");
  const [tagline, setTagline] = useState("");
  const [website, setWebsite] = useState("");
  const [pasteUrl, setPasteUrl] = useState("");
  const [logoSrc, setLogoSrc] = useState("");
  const [heroSrc, setHeroSrc] = useState(DEFAULT_HERO);
  const [themeColor, setThemeColor] = useState("");
  const [hours, setHours] = useState("");
  const [socials, setSocials] = useState<string[]>([]);
  const [view, setView] = useState<ViewMode>("side");
  const [plan, setPlan] = useState("$49/mo");
  const [branding, setBranding] = useState(false);
  const [extractBusy, setExtractBusy] = useState(false);
  const [extractMessage, setExtractMessage] = useState("");

  const launchHref = useMemo(() => {
    const params = new URLSearchParams();
    if (name.trim()) params.set("store_name", name.trim());
    if (cityState.trim()) params.set("city_state", cityState.trim());
    const socialText = [website.trim(), ...socials].filter(Boolean).join(" ");
    if (socialText) params.set("website_socials", socialText.slice(0, 300));
    params.set("plan_interest", plan);
    const notes = [tagline.trim(), hours.trim()].filter(Boolean).join(" · ");
    if (notes) params.set("notes", notes.slice(0, 400));
    if (branding) params.set("branding_services", "true");
    return `/get-started?${params.toString()}`;
  }, [name, cityState, website, socials, plan, tagline, hours, branding]);

  function readFile(file: File | undefined, setSrc: (value: string) => void) {
    if (!file) return;
    setSrc(URL.createObjectURL(file));
  }

  async function autoFill() {
    setExtractBusy(true);
    setExtractMessage("");
    try {
      const response = await csrfFetch("/api/public/preview-extract", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: pasteUrl.trim() }),
      });
      const body = await response.json().catch(() => ({})) as {
        ok?: boolean;
        error?: string;
        store_name?: string;
        tagline?: string;
        logo_url?: string;
        hero_url?: string;
        theme_color?: string;
        city_state?: string;
        address?: string;
        hours?: string;
        social_links?: string[];
        website?: string;
      };
      if (!response.ok || !body.ok) {
        setExtractMessage(body.error || "That website could not be read. You can still fill in the preview by hand.");
        return;
      }
      if (body.store_name) setName(body.store_name);
      if (body.tagline) setTagline(body.tagline);
      if (body.city_state) setCityState(body.city_state);
      else if (body.address) setCityState(body.address);
      if (body.website) setWebsite(body.website);
      if (body.logo_url) setLogoSrc(body.logo_url);
      if (body.hero_url) setHeroSrc(body.hero_url);
      if (body.theme_color) setThemeColor(body.theme_color);
      if (body.hours) setHours(body.hours);
      if (body.social_links?.length) setSocials(body.social_links.filter((href) => href.startsWith("https://")));
      setExtractMessage("The preview now uses the public details from that website. You can still edit every field.");
    } catch {
      setExtractMessage("That website could not be read. You can still fill in the preview by hand.");
    } finally {
      setExtractBusy(false);
    }
  }

  const showStandard = view === "side" || view === "standard";
  const showUpgraded = view === "side" || view === "upgraded";

  return (
    <div className="front-door preview-page">
      <header className="front-door-top">
        <div className="front-door-brand">
          <Link href="/" className="get-started-home"><CypressBoundLogo variant="light" showWordmark /></Link>
          <p className="front-door-kicker">Independent bookstores</p>
        </div>
        <div className="front-door-top-actions">
          <Link className="btn front-door-signin" href="/demos">See demo bookstores</Link>
          <Link className="btn front-door-signin" href="/get-started">Request bookstore access</Link>
        </div>
      </header>

      <section className="preview-autofill" aria-labelledby="preview-autofill-heading">
        <h1 id="preview-autofill-heading">Paste a bookstore&apos;s public website URL</h1>
        <div className="preview-autofill-row">
          <label className="field">Website address
            <input value={pasteUrl} onChange={(event) => setPasteUrl(event.target.value)} placeholder="https://yourbookstore.example" />
          </label>
          <button className="btn primary preview-autofill-btn" type="button" onClick={() => void autoFill()} disabled={extractBusy}>
            {extractBusy ? "Reading the website…" : "Auto-fill from website"}
          </button>
        </div>
        {extractMessage ? <p className="preview-autofill-note" role="status">{extractMessage}</p> : null}
      </section>

      <main className="front-door-main preview-main">
        <section className="demo-panel preview-controls" aria-labelledby="preview-fields-heading">
          <p className="eyebrow">Preview your store</p>
          <h2 id="preview-fields-heading">Build a storefront preview</h2>
          <p>Nothing here is saved to a live shop. Uploads stay on this page.</p>
          <div className="preview-fields">
            <label className="field">Bookstore name
              <input value={name} onChange={(event) => setName(event.target.value)} />
            </label>
            <label className="field">City / State
              <input value={cityState} onChange={(event) => setCityState(event.target.value)} />
            </label>
            <label className="field span">Tagline
              <input value={tagline} onChange={(event) => setTagline(event.target.value)} />
            </label>
            <label className="field span">Website
              <input value={website} onChange={(event) => setWebsite(event.target.value)} />
            </label>
            <label className="field">Logo
              <input type="file" accept="image/*" onChange={(event) => readFile(event.target.files?.[0], setLogoSrc)} />
            </label>
            <label className="field">Storefront photo
              <input type="file" accept="image/*" onChange={(event) => readFile(event.target.files?.[0], setHeroSrc)} />
            </label>
          </div>
          <div className="preview-banners" aria-label="Sample storefront photos">
            {BANNERS.map((banner) => (
              <button key={banner.src} type="button" className={heroSrc === banner.src ? "active" : ""} onClick={() => setHeroSrc(banner.src)}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={banner.src} alt="" />
                <span>{banner.label}</span>
              </button>
            ))}
          </div>
          <div className="preview-modes" role="group" aria-label="Preview layout">
            <button type="button" className={view === "side" ? "active" : ""} onClick={() => setView("side")}>Side-by-Side</button>
            <button type="button" className={view === "standard" ? "active" : ""} onClick={() => setView("standard")}>Standard (Normal)</button>
            <button type="button" className={view === "upgraded" ? "active" : ""} onClick={() => setView("upgraded")}>Upgraded (Premium)</button>
          </div>
        </section>

        <section className={`preview-stage preview-stage-${view}`} aria-label="Storefront previews">
          {showStandard ? (
            <StorePreview
              kind="standard"
              name={name}
              cityState={cityState}
              tagline={tagline}
              logoSrc={logoSrc}
              heroSrc={heroSrc}
              themeColor={themeColor}
              hours={hours}
              socials={socials}
              onLogoError={() => setLogoSrc("")}
              onHeroError={() => setHeroSrc(DEFAULT_HERO)}
            />
          ) : null}
          {showUpgraded ? (
            <div className="preview-upgraded-stack">
              <StorePreview
                kind="upgraded"
                name={name}
                cityState={cityState}
                tagline={tagline}
                logoSrc={logoSrc}
                heroSrc={heroSrc}
                themeColor={themeColor}
                hours={hours}
                socials={socials}
                onLogoError={() => setLogoSrc("")}
                onHeroError={() => setHeroSrc(DEFAULT_HERO)}
              />
              <aside className="preview-branding-card">
                <p className="eyebrow">Optional add-on</p>
                <h2>Bookstore Branding &amp; Design Services</h2>
                <p className="preview-branding-sub">Optional add-on fulfilled by Rampart Vigilance Publishing LLC</p>
                <p>Logo refresh, custom brand palette, storefront banners, and hands-on storefront setup for independent bookstores.</p>
                <label className="preview-branding-check">
                  <input type="checkbox" checked={branding} onChange={(event) => setBranding(event.target.checked)} />
                  Include RVP Branding &amp; Storefront Design Services in my request
                </label>
              </aside>
            </div>
          ) : null}
        </section>

        <section className="demo-panel preview-launch">
          <fieldset className="get-started-plan">
            <legend>Founder plan</legend>
            <label><input type="radio" name="preview_plan" checked={plan === "$49/mo"} onChange={() => setPlan("$49/mo")} /> $49/mo</label>
            <label><input type="radio" name="preview_plan" checked={plan === "$499/yr"} onChange={() => setPlan("$499/yr")} /> $499/yr</label>
          </fieldset>
          <p>No card charged today</p>
          <Link className="btn primary front-door-primary" href={launchHref}>Launch this storefront</Link>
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
