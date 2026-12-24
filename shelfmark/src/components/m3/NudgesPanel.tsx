// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { csrfFetch } from "@/lib/csrf-fetch";
import { useEffect, useState } from "react";

type Nudge = { id: string; kind: string; title: string; detail: string; catalog_item_id?: string; channel?: string; sku?: string; shelf_bin?: string | null };

export function NudgesPanel({ storeQuery, onError }: { storeQuery: string; onError: (value: string) => void }) {
  const [nudges, setNudges] = useState<Nudge[]>([]);
  useEffect(() => {
    csrfFetch(`/api/nudges?${storeQuery}`)
      .then((response) => response.json())
      .then((data: { nudges?: Nudge[] }) => setNudges(data.nudges ?? []))
      .catch((error: unknown) => onError(error instanceof Error ? error.message : "Could not load nudges."));
  }, [onError, storeQuery]);
  if (nudges.length === 0) return null;
  return (
    <section className="card" style={{ marginBottom: 14 }}>
      <h2>Nudges</h2>
      {nudges.slice(0, 6).map((nudge) => (
        <div key={nudge.id} className="banner">
          <strong>{nudge.title}</strong>
          {nudge.channel ? <span className="pill"> {nudge.channel}</span> : null}
          {nudge.sku ? <span className="pill"> {nudge.sku}{nudge.shelf_bin ? ` · ${nudge.shelf_bin}` : ""}</span> : null}
          <div className="muted">{nudge.detail}</div>
          {nudge.kind === "LOW_STOCK" && nudge.catalog_item_id ? (
            <button className="btn" type="button" onClick={() => {
              csrfFetch(`/api/nudges/draft-po?${storeQuery}`, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ catalog_item_id: nudge.catalog_item_id }),
              }).catch((error: unknown) => onError(error instanceof Error ? error.message : "Could not add the draft order."));
            }}>Add to draft order</button>
          ) : null}
        </div>
      ))}
    </section>
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
