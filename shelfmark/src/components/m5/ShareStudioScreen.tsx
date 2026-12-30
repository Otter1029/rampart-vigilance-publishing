// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { csrfFetch } from "@/lib/csrf-fetch";
import { useEffect, useRef, useState } from "react";
import { defaultCaption, type ShareKind } from "@/lib/social-share";

type Item = { id: string; title: string; author: string | null };
type Note = { id: string; title: string; body: string; kind: string };
type Brand = {
  primary_hex: string;
  accent_hex: string;
  surface_hex: string;
  logo_url: string | null;
} | null;

function drawCard(
  canvas: HTMLCanvasElement,
  input: {
    storeName: string;
    heading: string;
    title: string;
    byline: string;
    address: string;
    size: "square" | "landscape";
    primary: string;
    accent: string;
    surface: string;
    logo?: HTMLImageElement | null;
  },
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const width = input.size === "landscape" ? 1200 : 1080;
  const height = input.size === "landscape" ? 630 : 1080;
  canvas.width = width;
  canvas.height = height;
  ctx.fillStyle = input.primary;
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = input.accent;
  ctx.lineWidth = 8;
  ctx.strokeRect(28, 28, width - 56, height - 56);
  if (input.logo) {
    const maxW = 220;
    const maxH = 72;
    const scale = Math.min(maxW / input.logo.width, maxH / input.logo.height, 1);
    ctx.drawImage(input.logo, 72, 56, input.logo.width * scale, input.logo.height * scale);
  } else {
    ctx.fillStyle = input.accent;
    ctx.font = "600 32px Georgia, serif";
    ctx.fillText(input.storeName, 72, 110);
  }
  ctx.fillStyle = input.surface;
  ctx.font = input.size === "landscape" ? "700 34px Georgia, serif" : "700 42px Georgia, serif";
  ctx.fillText(input.heading, 72, input.size === "landscape" ? 180 : 240);
  ctx.font = input.size === "landscape" ? "700 48px Georgia, serif" : "700 64px Georgia, serif";
  wrapText(ctx, input.title, 72, input.size === "landscape" ? 250 : 360, width - 144, input.size === "landscape" ? 56 : 74);
  ctx.font = input.size === "landscape" ? "28px Georgia, serif" : "36px Georgia, serif";
  ctx.fillText(input.byline, 72, input.size === "landscape" ? 430 : 620);
  ctx.fillStyle = input.accent;
  ctx.fillRect(72, height - 168, 240, 4);
  ctx.fillStyle = input.surface;
  ctx.font = "30px Georgia, serif";
  ctx.fillText(input.storeName, 72, height - 118);
  ctx.font = "32px Georgia, serif";
  wrapText(ctx, input.address, 72, height - 74, width - 144, 36);
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxWidth: number, lineHeight: number) {
  const words = text.split(" ");
  let line = "";
  let top = y;
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > maxWidth) {
      ctx.fillText(line, x, top);
      line = word;
      top += lineHeight;
    } else {
      line = next;
    }
  }
  if (line) ctx.fillText(line, x, top);
}

export function ShareStudioScreen({
  storeQuery,
  storeName,
  address,
  branding,
  preset,
  onError,
}: {
  storeQuery: string;
  storeName: string;
  address: string;
  branding?: Brand;
  preset?: { kind: ShareKind; item?: Item; note?: Note } | null;
  onError: (value: string) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);
  const [kind, setKind] = useState<ShareKind>(preset?.kind ?? "NEW_ARRIVAL");
  const [itemId, setItemId] = useState(preset?.item?.id ?? "");
  const [noteId, setNoteId] = useState(preset?.note?.id ?? "");
  const [caption, setCaption] = useState("");
  const [notice, setNotice] = useState("");
  const [size, setSize] = useState<"square" | "landscape">("square");
  const [logo, setLogo] = useState<HTMLImageElement | null>(null);

  useEffect(() => {
    csrfFetch(`/api/catalog?${storeQuery}`)
      .then((res) => res.json())
      .then((data: { items?: Item[] }) => setItems((data.items ?? []).slice(0, 40)))
      .catch(() => onError("Could not load floor titles for sharing."));
    csrfFetch(`/api/announcements?${storeQuery}`)
      .then((res) => res.json())
      .then((data: { announcements?: Note[] }) => setNotes(data.announcements ?? []))
      .catch(() => undefined);
  }, [storeQuery, onError]);

  useEffect(() => {
    if (!branding?.logo_url) {
      setLogo(null);
      return;
    }
    const image = new Image();
    image.onload = () => setLogo(image);
    image.src = branding.logo_url;
  }, [branding?.logo_url]);

  const item = items.find((row) => row.id === itemId) ?? preset?.item ?? null;
  const note = notes.find((row) => row.id === noteId) ?? preset?.note ?? null;
  const title = kind === "ANNOUNCEMENT" ? (note?.title || "Store announcement") : (item?.title || "New arrival");
  const byline = kind === "ANNOUNCEMENT" ? (note?.body || "") : (item?.author || "");
  const heading = kind === "STAFF_PICK" ? "Staff pick" : kind === "ANNOUNCEMENT" ? "Store note" : "New arrival";
  const primary = branding?.primary_hex || "#173B2D";
  const accent = branding?.accent_hex || "#C59B27";
  const surface = branding?.surface_hex || "#F6F2E8";

  useEffect(() => {
    setCaption(defaultCaption({ kind, storeName, title, author: kind === "ANNOUNCEMENT" ? null : item?.author, detail: kind === "ANNOUNCEMENT" ? note?.body : null }));
  }, [kind, storeName, title, item?.author, note?.body]);

  useEffect(() => {
    if (canvasRef.current) drawCard(canvasRef.current, { storeName, heading, title, byline, address, size, primary, accent, surface, logo });
  }, [storeName, heading, title, byline, address, size, primary, accent, surface, logo]);

  function downloadPng() {
    if (!canvasRef.current) return;
    const link = document.createElement("a");
    link.download = "cypressbound-share-card.png";
    link.href = canvasRef.current.toDataURL("image/png");
    link.click();
  }

  async function handoff(target: "META" | "FACEBOOK" | "X") {
    try {
      const response = await csrfFetch(`/api/social/drafts?${storeQuery}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          source_kind: kind,
          catalog_item_id: kind === "ANNOUNCEMENT" ? null : itemId || null,
          announcement_id: kind === "ANNOUNCEMENT" ? noteId || null : null,
          caption,
          handoff_target: target,
          title,
        }),
      });
      const data = await response.json() as { handoff_url?: string; notice?: string; error?: string };
      if (!response.ok) throw new Error(data.error || "Could not save the draft.");
      await navigator.clipboard.writeText(caption).catch(() => undefined);
      downloadPng();
      if (data.handoff_url) window.open(data.handoff_url, "_blank", "noopener,noreferrer");
      setNotice(data.notice || "Draft saved. Publish only after you approve the copy.");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not hand off the draft.");
    }
  }

  return (
    <div className="grid-2">
      <section className="card">
        <h2>Counter Share Studio</h2>
        <p className="muted">Make a store-branded card on this device, edit the caption, then download the PNG or hand a draft to Meta Business Suite, Facebook, or X. Nothing posts until you approve it there.</p>
        <div className="toolbar">
          <button className={kind === "NEW_ARRIVAL" ? "btn primary" : "btn"} type="button" onClick={() => setKind("NEW_ARRIVAL")}>Share New Arrival</button>
          <button className={kind === "STAFF_PICK" ? "btn primary" : "btn"} type="button" onClick={() => setKind("STAFF_PICK")}>Staff Pick</button>
          <button className={kind === "ANNOUNCEMENT" ? "btn primary" : "btn"} type="button" onClick={() => setKind("ANNOUNCEMENT")}>Announcement</button>
        </div>
        <div className="toolbar">
          <button className={size === "square" ? "btn primary" : "btn"} type="button" onClick={() => setSize("square")}>1080×1080</button>
          <button className={size === "landscape" ? "btn primary" : "btn"} type="button" onClick={() => setSize("landscape")}>1200×630</button>
        </div>
        {kind === "ANNOUNCEMENT" ? (
          <label className="field">Announcement
            <select value={noteId} onChange={(event) => setNoteId(event.target.value)}>
              <option value="">Choose a closure or event</option>
              {notes.map((row) => <option key={row.id} value={row.id}>{row.title}</option>)}
            </select>
          </label>
        ) : (
          <label className="field">Title
            <select value={itemId} onChange={(event) => setItemId(event.target.value)}>
              <option value="">Choose a floor title</option>
              {items.map((row) => <option key={row.id} value={row.id}>{row.title}{row.author ? ` · ${row.author}` : ""}</option>)}
            </select>
          </label>
        )}
        <label className="field">Caption<textarea value={caption} onChange={(event) => setCaption(event.target.value)} rows={4} /></label>
        <div className="toolbar">
          <button className="btn primary" type="button" onClick={() => void handoff("META")}>Draft to Meta Business Suite</button>
          <button className="btn" type="button" onClick={downloadPng}>Download PNG</button>
          <button className="btn" type="button" onClick={() => void handoff("FACEBOOK")}>Draft to Facebook</button>
          <button className="btn" type="button" onClick={() => void handoff("X")}>Draft to X</button>
        </div>
        {notice ? <p className="banner match">{notice}</p> : null}
      </section>
      <section className="card">
        <h2>Share card</h2>
        <canvas ref={canvasRef} className="share-card" width={1080} height={1080} />
      </section>
    </div>
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
