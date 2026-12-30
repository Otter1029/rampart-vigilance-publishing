// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { csrfFetch } from "@/lib/csrf-fetch";
import { useEffect, useState } from "react";
import { barcodeSvg, labelSheetHtml, type LabelItem } from "@/lib/barcode-svg";

export function BarcodeLabelCard({
  storeQuery,
  focusItem,
  refreshKey = 0,
  onError,
}: {
  storeQuery: string;
  focusItem?: LabelItem | null;
  refreshKey?: number;
  onError: (value: string) => void;
}) {
  const [items, setItems] = useState<LabelItem[]>([]);
  const [mode, setMode] = useState<"avery5160" | "thermal">("avery5160");

  useEffect(() => {
    csrfFetch(`/api/catalog?${storeQuery}`)
      .then((response) => response.json())
      .then((data: { items?: Array<LabelItem & { is_sample?: boolean }> }) => {
        const rows = data.items ?? [];
        const live = rows.filter((item) => !item.is_sample);
        const pool = live.length ? live : rows;
        const focused = focusItem ? [focusItem, ...pool.filter((item) => item.sku !== focusItem.sku)] : pool;
        setItems(focused.slice(0, 30));
      })
      .catch(() => onError("Could not load titles for barcode labels."));
  }, [focusItem, onError, refreshKey, storeQuery]);

  function printLabels() {
    const sheet = window.open("", "cypressbound-labels");
    if (!sheet) {
      onError("Allow pop-ups to print barcode labels.");
      return;
    }
    sheet.document.write(labelSheetHtml(items, mode));
    sheet.document.close();
    sheet.focus();
    sheet.print();
  }

  return (
    <section className="card label-card">
      <h2>Printable shelf and book barcode labels</h2>
      <p className="muted">Client-side SVG labels for Avery 5160 sheets and 2×1 inch thermal stock. No paid barcode service.</p>
      <div className="toolbar">
        <button className={mode === "avery5160" ? "btn primary" : "btn"} type="button" onClick={() => setMode("avery5160")}>Avery 5160 · 1×2.625 in</button>
        <button className={mode === "thermal" ? "btn primary" : "btn"} type="button" onClick={() => setMode("thermal")}>Thermal · 2×1 in</button>
        <button className="btn primary" type="button" onClick={printLabels} disabled={items.length === 0}>Print labels</button>
      </div>
      <div className={`label-preview ${mode}`}>
        {items.slice(0, 6).map((item) => (
          <article key={item.sku} className="label-chip">
            <div dangerouslySetInnerHTML={{ __html: barcodeSvg(item.isbn_13 || item.sku, 180, 32) }} />
            <strong>{item.title}</strong>
            <span>{item.isbn_13 || item.sku} · {item.condition_grade || "NEW"} · {item.shelf_bin || "UNSHELVED"} · {item.retail_price_cents == null ? "—" : `$${(item.retail_price_cents / 100).toFixed(2)}`}</span>
          </article>
        ))}
      </div>
      {items.length === 0 ? <p className="muted">No live titles yet. Clear sample data and import or scan the floor first.</p> : null}
    </section>
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
