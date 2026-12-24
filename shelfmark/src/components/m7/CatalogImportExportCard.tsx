// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { csrfFetch } from "@/lib/csrf-fetch";
import { useState } from "react";

type Preview = {
  dry_run: boolean;
  preview?: Array<{ line: number; sku: string; title: string; action: string; errors: string[] }>;
  summary?: { insert: number; update: number; skip: number };
  inserted?: number;
  updated?: number;
  skipped?: number;
};

type Report = { kind: string; included: number; excluded: Array<{ sku: string; title: string; reason: string }> };

const SAMPLE_CSV = `sku,isbn_13,title,author,item_type,condition_grade,qty_on_hand,retail_price,online_list_price,buyer_condition_note
,9780143127741,Sample Import Title,Sample Author,book_new,NEW,1,16.00,18.99,Clean unread copy`;

export function CatalogImportExportCard({
  storeQuery,
  onError,
  onChanged,
}: {
  storeQuery: string;
  onError: (value: string) => void;
  onChanged: () => void;
}) {
  const [csv, setCsv] = useState(SAMPLE_CSV);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [report, setReport] = useState<Report | null>(null);

  async function runImport(dryRun: boolean) {
    try {
      const response = await csrfFetch(`/api/v1/staff/catalog/import?${storeQuery}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ csv, dry_run: dryRun }),
      });
      const data = await response.json() as Preview & { error?: string };
      if (!response.ok) throw new Error(data.error || "Import failed.");
      setPreview(data);
      if (!dryRun) onChanged();
    } catch (error) {
      onError(error instanceof Error ? error.message : "Import failed.");
    }
  }

  async function loadReport(kind: string) {
    try {
      const response = await csrfFetch(`/api/v1/staff/exports/${kind}?${storeQuery}&preview=1`);
      const data = await response.json() as Report & { error?: string };
      if (!response.ok) throw new Error(data.error || "Could not validate that export.");
      setReport(data);
    } catch (error) {
      onError(error instanceof Error ? error.message : "Could not validate that export.");
    }
  }

  async function download(kind: string) {
    try {
      const response = await csrfFetch(`/api/v1/staff/exports/${kind}?${storeQuery}`);
      if (!response.ok) {
        const data = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(data.error || "Could not download that export.");
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const disposition = response.headers.get("content-disposition") || "";
      const match = /filename="([^"]+)"/.exec(disposition);
      link.href = url;
      link.download = match?.[1] || `${kind}-listings.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      onError(error instanceof Error ? error.message : "Could not download that export.");
    }
  }

  return (
    <section className="card import-export-card">
      <h2>Bulk CSV import and marketplace exports</h2>
      <p className="muted">Preview the Dec 30 inventory file first. Marketplace files keep the $8.00 net floor, one-channel routing, and spreadsheet-safe columns.</p>
      <label className="field span">Catalog CSV<textarea value={csv} onChange={(event) => setCsv(event.target.value)} rows={6} /></label>
      <div className="toolbar">
        <button className="btn" type="button" onClick={() => void runImport(true)}>Preview changes first</button>
        <button className="btn primary" type="button" onClick={() => void runImport(false)}>Save catalog changes</button>
      </div>
      {preview ? (
        <div className="import-report">
          <p>{preview.dry_run ? "Preview" : "Saved"} · insert {preview.summary?.insert ?? preview.inserted ?? 0} · update {preview.summary?.update ?? preview.updated ?? 0} · skip {preview.summary?.skip ?? preview.skipped ?? 0}</p>
          {(preview.preview ?? []).slice(0, 8).map((row) => (
            <p key={`${row.line}-${row.sku}`} className="muted">Line {row.line}: {row.action} · {row.title || "untitled"}{row.errors.length ? ` · ${row.errors.join(" ")}` : ""}</p>
          ))}
        </div>
      ) : null}
      <div className="toolbar">
        <button className="btn primary" type="button" onClick={() => { void loadReport("square"); void download("square"); }}>Square Item Library CSV</button>
        <button className="btn" type="button" onClick={() => { void loadReport("amazon"); void download("amazon"); }}>Amazon Seller Central</button>
        <button className="btn" type="button" onClick={() => { void loadReport("ebay"); void download("ebay"); }}>eBay Seller Hub</button>
        <button className="btn" type="button" onClick={() => { void loadReport("abebooks"); void download("abebooks"); }}>AbeBooks</button>
      </div>
      {report ? (
        <div className="export-report">
          <p>{report.kind} validation · {report.included} included · {report.excluded.length} held back</p>
          {report.excluded.slice(0, 6).map((row) => (
            <p key={`${row.sku}-${row.reason}`} className="muted">{row.sku} · {row.title} · {row.reason}</p>
          ))}
        </div>
      ) : null}
    </section>
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
