// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { useState } from "react";
import { csrfFetch } from "@/lib/csrf-fetch";

type CatalogHit = {
  title: string;
  author: string | null;
  isbn: string | null;
  condition: string | null;
  retail_price_cents: number | null;
  in_stock: boolean;
};

function money(cents: number | null): string {
  if (cents == null) return "Price at the store";
  return `$${(cents / 100).toFixed(2)}`;
}

export function PublicCatalogSearch({ storeSlug }: { storeSlug: string }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CatalogHit[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function search() {
    const trimmed = query.trim();
    if (!trimmed) {
      setResults([]);
      setError("");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await csrfFetch(`/api/public/${encodeURIComponent(storeSlug)}/catalog?q=${encodeURIComponent(trimmed)}`);
      const data = await response.json() as { results?: CatalogHit[]; error?: string };
      if (!response.ok) throw new Error(data.error || "Could not search the catalog.");
      setResults(Array.isArray(data.results) ? data.results.slice(0, 10) : []);
    } catch (err) {
      setResults(null);
      setError(err instanceof Error ? err.message : "Could not search the catalog.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="public-store-card">
      <h2>Search the shelves</h2>
      <p className="muted">Look up a title, author, or ISBN. Results show public shelf details only.</p>
      <form
        className="public-catalog-search"
        onSubmit={(event) => {
          event.preventDefault();
          void search();
        }}
      >
        <label className="field span">
          Search
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Title, author, or ISBN"
            autoComplete="off"
          />
        </label>
        <button className="btn primary" type="submit" disabled={busy}>{busy ? "Searching…" : "Search"}</button>
      </form>
      {error ? <p className="field-error">{error}</p> : null}
      {results ? (
        results.length ? (
          <ul className="public-catalog-results">
            {results.map((hit, index) => (
              <li key={`${hit.isbn ?? hit.title}-${index}`}>
                <strong>{hit.title}</strong>
                <span>{hit.author || "Author not listed"}</span>
                <span>{hit.isbn || "ISBN not listed"} · {hit.condition || "Condition not listed"}</span>
                <span>{money(hit.retail_price_cents)} · {hit.in_stock ? "In stock" : "Not on the shelf"}</span>
              </li>
            ))}
          </ul>
        ) : <p>No matching books are listed for that search.</p>
      ) : null}
    </section>
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
