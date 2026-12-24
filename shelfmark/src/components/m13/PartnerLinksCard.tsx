// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { csrfFetch } from "@/lib/csrf-fetch";
import { useEffect, useState } from "react";

export function PartnerLinksCard({
  storeQuery,
  role,
  onError,
}: {
  storeQuery: string;
  role: string;
  onError: (value: string) => void;
}) {
  const manager = role === "OWNER" || role === "CO_OWNER_MANAGER";
  const [account, setAccount] = useState("");
  const [code, setCode] = useState("");
  const [bookshop, setBookshop] = useState("");
  const [libro, setLibro] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    csrfFetch(`/api/wholesale/settings?${storeQuery}`, { cache: "no-store" })
      .then((res) => res.json())
      .then((data: { settings?: { ingram_account_number: string | null; store_account_code: string | null; bookshop_org_url: string | null; libro_fm_url: string | null } }) => {
        setAccount(data.settings?.ingram_account_number || "");
        setCode(data.settings?.store_account_code || "");
        setBookshop(data.settings?.bookshop_org_url || "");
        setLibro(data.settings?.libro_fm_url || "");
      })
      .catch(() => onError("Could not load partner links."));
  }, [storeQuery, onError]);

  async function save() {
    try {
      const response = await csrfFetch(`/api/wholesale/settings?${storeQuery}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ingram_account_number: account,
          store_account_code: code,
          bookshop_org_url: bookshop,
          libro_fm_url: libro,
        }),
      });
      const data = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(data.error || "Could not save those links.");
      setNotice("Partner links saved.");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not save those links.");
    }
  }

  if (!manager) return null;

  return (
    <section className="card partner-links-card">
      <h2>Online & Audiobook Partner Links</h2>
      <p className="muted">Optional shop links for readers who want to order online or listen to an audiobook.</p>
      {notice ? <div className="banner match" role="status">{notice}</div> : null}
      <div className="fields">
        <label className="field">Ingram account number<input value={account} onChange={(event) => setAccount(event.target.value)} placeholder="Optional" /></label>
        <label className="field">Bookstore account code (optional)<input value={code} onChange={(event) => setCode(event.target.value)} /></label>
        <label className="field span">Bookshop.org shop link<input value={bookshop} onChange={(event) => setBookshop(event.target.value)} placeholder="https://bookshop.org/shop/your-store" /></label>
        <label className="field span">Libro.fm audiobook link<input value={libro} onChange={(event) => setLibro(event.target.value)} placeholder="https://libro.fm/your-store" /></label>
      </div>
      <button className="btn copper" type="button" onClick={() => { void save(); }}>Save partner links</button>
    </section>
  );
}
