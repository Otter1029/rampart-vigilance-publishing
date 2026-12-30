// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { useMemo, useState } from "react";
import { DEMO_CATALOG } from "@/lib/demo-storefronts";

export function DemoCatalog() {
  const [query, setQuery] = useState("");
  const titles = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return DEMO_CATALOG;
    return DEMO_CATALOG.filter((row) => `${row.title} ${row.author}`.toLowerCase().includes(needle));
  }, [query]);

  return (
    <section className="demo-panel" aria-labelledby="demo-catalog-heading">
      <p className="eyebrow">Sample shelves</p>
      <h2 id="demo-catalog-heading">Search the sample catalog</h2>
      <label className="field">Find a title
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Try Austen or Walden" />
      </label>
      <ul className="demo-catalog">
        {titles.map((row) => (
          <li key={row.title}>
            <strong>{row.title}</strong>
            <span>{row.author}</span>
            <span>{row.price}</span>
            <span>{row.stock}</span>
          </li>
        ))}
      </ul>
      {titles.length === 0 ? <p>No sample titles match that search.</p> : null}
    </section>
  );
}
