// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { csrfFetch } from "@/lib/csrf-fetch";
import { partnerErrorsForField, partnerUrlError } from "@/lib/partner-url";
import { useEffect, useRef, useState } from "react";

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
  const [bookshopError, setBookshopError] = useState("");
  const [libroError, setLibroError] = useState("");
  const edited = useRef(false);

  useEffect(() => {
    csrfFetch(`/api/wholesale/settings?${storeQuery}`, { cache: "no-store" })
      .then((res) => res.json())
      .then((data: { settings?: { ingram_account_number: string | null; store_account_code: string | null; bookshop_org_url: string | null; libro_fm_url: string | null } }) => {
        if (edited.current) return;
        setAccount(data.settings?.ingram_account_number || "");
        setCode(data.settings?.store_account_code || "");
        setBookshop(data.settings?.bookshop_org_url || "");
        setLibro(data.settings?.libro_fm_url || "");
      })
      .catch(() => onError("Could not load partner links."));
  }, [storeQuery, onError]);

  async function save() {
    const nextBookshop = partnerUrlError(bookshop, "bookshop.org");
    const nextLibro = partnerUrlError(libro, "libro.fm");
    setBookshopError(nextBookshop);
    setLibroError(nextLibro);
    setNotice("");
    if (nextBookshop || nextLibro) return;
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
      const data = await response.json().catch(() => ({})) as { error?: string; field?: string };
      if (!response.ok) {
        const message = data.error || "Could not save those links.";
        const placed = partnerErrorsForField(data.field, message);
        if (placed.bookshop || placed.libro) {
          setBookshopError(placed.bookshop);
          setLibroError(placed.libro);
        } else {
          onError(message);
        }
        return;
      }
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
        <label className="field">Ingram account number<input value={account} onChange={(event) => { edited.current = true; setAccount(event.target.value); }} placeholder="Optional" /></label>
        <label className="field">Bookstore account code (optional)<input value={code} onChange={(event) => { edited.current = true; setCode(event.target.value); }} /></label>
        <label className="field span">Bookshop.org shop link
          <input
            className={bookshopError ? "field-invalid" : ""}
            value={bookshop}
            onChange={(event) => { edited.current = true; setBookshop(event.target.value); setBookshopError(""); }}
            placeholder="https://bookshop.org/shop/your-store"
          />
          {bookshopError ? <span className="field-error">{bookshopError}</span> : null}
        </label>
        <label className="field span">Libro.fm audiobook link
          <input
            className={libroError ? "field-invalid" : ""}
            value={libro}
            onChange={(event) => { edited.current = true; setLibro(event.target.value); setLibroError(""); }}
            placeholder="https://libro.fm/your-store"
          />
          {libroError ? <span className="field-error">{libroError}</span> : null}
        </label>
      </div>
      <button className="btn copper" type="button" onClick={() => { void save(); }}>Save partner links</button>
    </section>
  );
}
