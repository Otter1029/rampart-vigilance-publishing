// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { csrfFetch } from "@/lib/csrf-fetch";
import { useEffect, useMemo, useState } from "react";
import { ChannelPills, type ChannelPill } from "./m5/ChannelPills";
import { PoweredByPill } from "./m6/PoweredByPill";
import { applyBrandVars } from "@/lib/apply-brand";

const GENRES = ["Fiction", "Mystery", "History", "Kids", "Westerns", "Classics"];
const FORMATS = ["Hardcover", "Paperback", "Mass market"];

type Profile = {
  account: { email_normalized: string; display_name: string | null; reading_genres: string[]; format_prefs: string[]; newsletter_opt_in: boolean; avatar_key: string | null };
  balances: { TRADE_IN: number; LOYALTY_REWARD: number; COFFEE_PERK: number };
  coffee_note: string;
  customer: { points_balance: number; qualifying_spend_cents: number; tier_name: string | null } | null;
  nextTier: { tier_name: string; min_annual_spend_cents: number } | null;
  holds: Array<{ request_id: string; title: string; status: string }>;
  contributions: Array<{ amount_cents: number; reward_tier_code: string | null }>;
  history: Array<{ credit_bucket: string; entry_type: string; amount_cents: number; note: string | null }>;
  storeName: string;
};

const money = (cents: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
const BUCKET: Record<string, string> = { TRADE_IN: "Trade-in", LOYALTY_REWARD: "Loyalty reward", COFFEE_PERK: "Coffee perk" };
const ENTRY: Record<string, string> = { TRADE_IN_CREDIT: "Trade-in credit", LOYALTY_REWARD: "Loyalty reward", FUNDRAISER_PERK: "Fundraiser perk", REDEMPTION: "Redeemed" };

function asList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

export function CustomerAccount({ storeSlug }: { storeSlug: string }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [notice, setNotice] = useState("");
  const [preview, setPreview] = useState("");
  const [token, setToken] = useState("");
  const [giftCode, setGiftCode] = useState("");
  const [giftBalance, setGiftBalance] = useState("");
  const [profile, setProfile] = useState<Profile | null>(null);
  const [picks, setPicks] = useState<Array<{ id: string; title: string; author: string | null; retail_price_cents: number | null }>>([]);
  const [genres, setGenres] = useState<string[]>([]);
  const [formats, setFormats] = useState<string[]>([]);
  const [avatarUrl, setAvatarUrl] = useState("");
  const [channels, setChannels] = useState<ChannelPill[]>([]);
  const [brand, setBrand] = useState({
    displayName: "This bookstore",
    address: "",
    email: "",
    logoUrl: null as string | null,
    showPoweredBy: true,
    poweredByUrl: `https://cypressbound.com?ref=${encodeURIComponent(storeSlug)}`,
  });

  const authHeaders = useMemo(() => ({
    "content-type": "application/json",
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  }), [token]);

  async function load(access = token) {
    const headers = { "content-type": "application/json", ...(access ? { authorization: `Bearer ${access}` } : {}) };
    const response = await csrfFetch("/api/v1/customer/me", { headers, credentials: "include" });
    if (!response.ok) return;
    const data = await response.json() as Profile;
    setProfile(data);
    setGenres(asList(data.account.reading_genres));
    setFormats(asList(data.account.format_prefs));
    const pickResponse = await csrfFetch("/api/v1/customer/picks", { headers, credentials: "include" });
    if (pickResponse.ok) {
      const pickData = await pickResponse.json() as { picks: typeof picks };
      setPicks(pickData.picks ?? []);
    }
    if (data.account.avatar_key) {
      const photo = await csrfFetch("/api/v1/customer/avatar", { headers: access ? { authorization: `Bearer ${access}` } : {}, credentials: "include" });
      if (photo.ok) setAvatarUrl(URL.createObjectURL(await photo.blob()));
    }
  }

  useEffect(() => {
    csrfFetch(`/api/public/${encodeURIComponent(storeSlug)}/channels`)
      .then((response) => response.json())
      .then((data: { channels?: ChannelPill[] }) => setChannels(data.channels ?? []))
      .catch(() => undefined);
    csrfFetch(`/api/public/${encodeURIComponent(storeSlug)}/branding`)
      .then((response) => response.json())
      .then((data: { displayName?: string; address?: string; email?: string | null; logoUrl?: string | null; showPoweredBy?: boolean; poweredByUrl?: string; primary?: string; accent?: string; surface?: string; ink?: string }) => {
        setBrand({
          displayName: data.displayName || "This bookstore",
          address: data.address || "",
          email: data.email || "",
          logoUrl: data.logoUrl ?? null,
          showPoweredBy: data.showPoweredBy !== false,
          poweredByUrl: data.poweredByUrl || `https://cypressbound.com?ref=${encodeURIComponent(storeSlug)}`,
        });
        if (data.primary && data.accent && data.surface && data.ink) {
          applyBrandVars({ primary: data.primary, accent: data.accent, surface: data.surface, ink: data.ink });
        }
      })
      .catch(() => undefined);
  }, [storeSlug]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const magic = params.get("token");
    if (magic) {
      csrfFetch("/api/v1/customer/auth/magic-link/consume", {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ token: magic }),
      }).then(async (response) => {
        const data = await response.json() as { access_token?: string; error?: string };
        if (!response.ok || !data.access_token) throw new Error(data.error || "That sign-in link is no longer valid.");
        setToken(data.access_token);
        window.history.replaceState({}, "", window.location.pathname);
        await load(data.access_token);
      }).catch((error: unknown) => setNotice(error instanceof Error ? error.message : "Could not sign in."));
      return;
    }
    void load();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (!profile) {
    return (
      <main className="account-shell">
        <header className="account-top">
          <span className="brand-lockup">
            {brand.logoUrl ? (
              // Store logo bytes are served with a locked-down content policy.
              // eslint-disable-next-line @next/next/no-img-element
              <img className="store-logo" src={brand.logoUrl} alt="" referrerPolicy="no-referrer" />
            ) : null}
            <strong>{brand.displayName}</strong>
          </span>
          <span>Customer Portal</span>
        </header>
        <h1>Customer account</h1>
        <p className="muted">{brand.displayName} · {brand.address}</p>
        {notice ? <p className="banner">{notice}</p> : null}
        <label className="field">Email<input value={email} onChange={(event) => setEmail(event.target.value)} /></label>
        <button className="btn primary" type="button" onClick={() => {
          csrfFetch("/api/v1/customer/auth/magic-link", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ email, store_slug: storeSlug }),
          }).then(async (response) => {
            const data = await response.json() as { devPreviewUrl?: string; error?: string; emailDelivery?: boolean; message?: string };
            if (!response.ok) throw new Error(data.error || "Could not send the sign-in link.");
            setPreview(data.devPreviewUrl || "");
            setNotice(data.emailDelivery === false
              ? (data.message || "Email sign-in links activate once store email is configured.")
              : "Check your email for a 15-minute sign-in link.");
          }).catch((error: unknown) => setNotice(error instanceof Error ? error.message : "Could not send the link."));
        }}>Email me a sign-in link</button>
        {preview ? <p><a href={preview}>Open sandbox sign-in link</a></p> : null}
        <label className="field">Password<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>
        <ChannelPills channels={channels} />
        <button className="btn" type="button" onClick={() => {
          csrfFetch("/api/v1/customer/auth/password", {
            method: "POST",
            headers: { "content-type": "application/json" },
            credentials: "include",
            body: JSON.stringify({ email, password, store_slug: storeSlug }),
          }).then(async (response) => {
            const data = await response.json() as { access_token?: string; error?: string };
            if (!response.ok || !data.access_token) throw new Error(data.error || "Email or password did not match.");
            setToken(data.access_token);
            await load(data.access_token);
          }).catch((error: unknown) => setNotice(error instanceof Error ? error.message : "Could not sign in."));
        }}>Sign in with password</button>
        <section className="card">
          <h2>Gift card balance</h2>
          <label className="field">Gift card code<input value={giftCode} onChange={(event) => setGiftCode(event.target.value)} /></label>
          <button className="btn" type="button" onClick={() => {
            csrfFetch(`/api/v1/public/${encodeURIComponent(storeSlug)}/gift-cards/balance`, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ code: giftCode }),
            }).then(async (response) => {
              const data = await response.json() as { gift_card?: { code_last4: string; current_balance_cents: number; status: string }; error?: string };
              if (!response.ok || !data.gift_card) throw new Error(data.error || "Gift card not found.");
              setGiftBalance(`Card ending ${data.gift_card.code_last4} · ${data.gift_card.status} · ${money(data.gift_card.current_balance_cents)}`);
            }).catch((error: unknown) => setGiftBalance(error instanceof Error ? error.message : "Could not check that gift card."));
          }}>Check gift card</button>
          {giftBalance ? <p>{giftBalance}</p> : null}
        </section>
        <PoweredByPill href={brand.poweredByUrl} show={brand.showPoweredBy} />
        <footer className="account-footer">{brand.address} · {brand.email}</footer>
      </main>
    );
  }

  const progress = profile.nextTier
    ? Math.min(100, Math.round(((profile.customer?.qualifying_spend_cents ?? 0) / profile.nextTier.min_annual_spend_cents) * 100))
    : 100;

  return (
    <main className="account-shell">
      <header className="account-top">
        <span className="brand-lockup">
          {brand.logoUrl ? (
            // Store logo bytes are served with a locked-down content policy.
            // eslint-disable-next-line @next/next/no-img-element
            <img className="store-logo" src={brand.logoUrl} alt="" referrerPolicy="no-referrer" />
          ) : null}
          <strong>{brand.displayName || profile.storeName}</strong>
        </span>
        <span>Customer Portal</span>
      </header>
      <h1>{brand.displayName || profile.storeName} account</h1>
      <p>{profile.account.display_name || profile.account.email_normalized}</p>
      {avatarUrl ? (
        // Avatar bytes are served by the customer API with a locked-down content policy.
        // eslint-disable-next-line @next/next/no-img-element
        <img className="avatar" src={avatarUrl} alt="" referrerPolicy="no-referrer" />
      ) : null}
      <div className="upload-row">
        <label className="btn primary upload-btn">
          Upload profile photo
          <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => {
            const file = event.target.files?.[0];
            if (!file) return;
            const body = new FormData();
            body.set("photo", file);
            csrfFetch("/api/v1/customer/avatar", { method: "POST", headers: token ? { authorization: `Bearer ${token}` } : {}, credentials: "include", body })
              .then(async (response) => {
                if (!response.ok) throw new Error("Use a JPEG, PNG, or WebP photo under 2 MB.");
                await load();
              })
              .catch((error: unknown) => setNotice(error instanceof Error ? error.message : "Could not save the photo."));
          }} />
        </label>
      </div>
      <section className="card">
        <h2>Gift card balance</h2>
        <label className="field">Gift card code<input value={giftCode} onChange={(event) => setGiftCode(event.target.value)} /></label>
        <button className="btn" type="button" onClick={() => {
          csrfFetch(`/api/v1/public/${encodeURIComponent(storeSlug)}/gift-cards/balance`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ code: giftCode }),
          }).then(async (response) => {
            const data = await response.json() as { gift_card?: { code_last4: string; current_balance_cents: number; status: string }; error?: string };
            if (!response.ok || !data.gift_card) throw new Error(data.error || "Gift card not found.");
            setGiftBalance(`Card ending ${data.gift_card.code_last4} · ${data.gift_card.status} · ${money(data.gift_card.current_balance_cents)}`);
          }).catch((error: unknown) => setGiftBalance(error instanceof Error ? error.message : "Could not check that gift card."));
        }}>Check gift card</button>
        {giftBalance ? <p>{giftBalance}</p> : null}
      </section>
      <section className="card">
        <h2>Store credit</h2>
        <p>Trade-in {money(profile.balances.TRADE_IN)}</p>
        <p>Loyalty reward {money(profile.balances.LOYALTY_REWARD)}</p>
        <p>Coffee perk {money(profile.balances.COFFEE_PERK)}</p>
        <p className="muted">{profile.coffee_note}</p>
      </section>
      <section className="card">
        <h2>Loyalty</h2>
        <p>{profile.customer?.tier_name || "Page Turner"} · {profile.customer?.points_balance ?? 0} points</p>
        <div className="thermo" aria-label="Loyalty tier progress"><span style={{ width: `${progress}%` }} /></div>
        {profile.nextTier ? <p className="muted">Next {profile.nextTier.tier_name} at {money(profile.nextTier.min_annual_spend_cents)}</p> : null}
      </section>
      <section className="card">
        <h2>Purchase history</h2>
        {profile.history.length === 0 ? <p className="muted">No store-credit activity yet.</p> : profile.history.map((row, index) => (
          <p key={`${row.entry_type}-${index}`}>{BUCKET[row.credit_bucket] || "Store credit"} · {row.note || ENTRY[row.entry_type] || "Credit entry"} · {money(row.amount_cents)}</p>
        ))}
      </section>
      <section className="card">
        <h2>Wish list and holds</h2>
        {profile.holds.length === 0 ? <p className="muted">No holds yet.</p> : profile.holds.map((hold) => <p key={hold.request_id}>{hold.request_id} · {hold.title} · {hold.status}</p>)}
      </section>
      <section className="card">
        <h2>Fundraiser</h2>
        {profile.contributions.length === 0 ? <p className="muted">No fundraiser contributions yet.</p> : profile.contributions.map((row, index) => (
          <p key={index}>{money(row.amount_cents)} · {row.reward_tier_code || "Thank you"}</p>
        ))}
      </section>
      <section className="card">
        <h2>Reading interests</h2>
        <div className="toolbar">
          {GENRES.map((genre) => (
            <button key={genre} className={genres.includes(genre) ? "btn primary" : "btn"} type="button" onClick={() => setGenres((current) => current.includes(genre) ? current.filter((item) => item !== genre) : [...current, genre])}>{genre}</button>
          ))}
        </div>
        <div className="toolbar">
          {FORMATS.map((format) => (
            <button key={format} className={formats.includes(format) ? "btn primary" : "btn"} type="button" onClick={() => setFormats((current) => current.includes(format) ? current.filter((item) => item !== format) : [...current, format])}>{format}</button>
          ))}
        </div>
        <button className="btn primary" type="button" onClick={() => {
          csrfFetch("/api/v1/customer/me", { method: "PATCH", headers: authHeaders, credentials: "include", body: JSON.stringify({ reading_genres: genres, format_prefs: formats }) })
            .then(() => load())
            .catch(() => setNotice("Could not save reading interests."));
        }}>Save interests</button>
      </section>
      <section className="card">
        <h2>In-Stock Picks at {brand.displayName}</h2>
        {picks.length === 0 ? <p className="muted">No in-stock picks match these interests yet.</p> : null}
        {picks.map((pick) => (
          <div key={pick.id} className="toolbar">
            <span>{pick.title}{pick.author ? ` · ${pick.author}` : ""} · {pick.retail_price_cents == null ? "—" : money(pick.retail_price_cents)}</span>
            <button className="btn" type="button" onClick={() => {
              csrfFetch("/api/v1/customer/holds", { method: "POST", headers: authHeaders, credentials: "include", body: JSON.stringify({ catalog_item_id: pick.id }) })
                .then(async (response) => {
                  const data = await response.json() as { request_id?: string; error?: string };
                  if (!response.ok) throw new Error(data.error || "Could not request the hold.");
                  setNotice(`Hold requested: ${data.request_id}`);
                  await load();
                })
                .catch((error: unknown) => setNotice(error instanceof Error ? error.message : "Could not request the hold."));
            }}>Request Hold</button>
          </div>
        ))}
      </section>
      <section className="card">
        <h2>Newsletter</h2>
        <button className="btn" type="button" onClick={() => {
          csrfFetch("/api/v1/customer/newsletter", { method: "POST", headers: authHeaders, credentials: "include", body: JSON.stringify({ opt_in: !profile.account.newsletter_opt_in }) })
            .then(() => load())
            .catch(() => setNotice("Could not update the newsletter."));
        }}>{profile.account.newsletter_opt_in ? "Unsubscribe" : "Opt in to the newsletter"}</button>
      </section>
      {notice ? <p className="banner">{notice}</p> : null}
      {channels.length > 0 ? (
        <section className="card">
          <h2>Website & socials</h2>
          <ChannelPills channels={channels} />
        </section>
      ) : null}
      <button className="btn" type="button" onClick={() => {
        csrfFetch("/api/v1/customer/auth/logout", { method: "POST", headers: authHeaders, credentials: "include" })
          .then(() => { setProfile(null); setToken(""); setNotice("You are signed out."); })
          .catch(() => setNotice("Could not sign out."));
      }}>Sign out</button>
      <button className="btn danger-hover" type="button" onClick={() => {
        csrfFetch("/api/v1/customer/me", { method: "DELETE", headers: authHeaders, credentials: "include" })
          .then(() => { setProfile(null); setToken(""); setNotice("Your account was deleted."); })
          .catch(() => setNotice("Could not delete the account."));
      }}>Delete my account</button>
      <PoweredByPill href={brand.poweredByUrl} show={brand.showPoweredBy} />
      <footer className="account-footer">{brand.address} · {brand.email}</footer>
    </main>
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
