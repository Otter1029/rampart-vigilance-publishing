// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { useEffect, useRef, useState } from "react";
import { defaultCaption, type ShareKind } from "@/lib/social-share";

type Item = { id: string; title: string; author: string | null };
type Note = { id: string; title: string; body: string; kind: string };

function drawCard(canvas: HTMLCanvasElement, input: { storeName: string; heading: string; title: string; byline: string; address: string }) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  canvas.width = 1080;
  canvas.height = 1080;
  ctx.fillStyle = "#173B2D";
  ctx.fillRect(0, 0, 1080, 1080);
  ctx.strokeStyle = "#C59B27";
  ctx.lineWidth = 8;
  ctx.strokeRect(36, 36, 1008, 1008);
  ctx.fillStyle = "#C59B27";
  ctx.font = "600 36px Georgia, serif";
  ctx.fillText("CypressBound", 80, 140);
  ctx.fillStyle = "#F6F2E8";
  ctx.font = "700 42px Georgia, serif";
  ctx.fillText(input.heading, 80, 240);
  ctx.font = "700 64px Georgia, serif";
  wrapText(ctx, input.title, 80, 360, 920, 74);
  ctx.font = "36px Georgia, serif";
  ctx.fillText(input.byline, 80, 620);
  ctx.fillStyle = "#C59B27";
  ctx.fillRect(80, 860, 240, 4);
  ctx.fillStyle = "#F6F2E8";
  ctx.font = "28px Georgia, serif";
  ctx.fillText(input.storeName, 80, 920);
  ctx.font = "24px Georgia, serif";
  wrapText(ctx, input.address, 80, 968, 920, 30);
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
  preset,
  onError,
}: {
  storeQuery: string;
  storeName: string;
  address: string;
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

  useEffect(() => {
    fetch(`/api/catalog?${storeQuery}`)
      .then((res) => res.json())
      .then((data: { items?: Item[] }) => setItems((data.items ?? []).slice(0, 40)))
      .catch(() => onError("Could not load floor titles for sharing."));
    fetch(`/api/announcements?${storeQuery}`)
      .then((res) => res.json())
      .then((data: { announcements?: Note[] }) => setNotes(data.announcements ?? []))
      .catch(() => undefined);
  }, [storeQuery, onError]);

  const item = items.find((row) => row.id === itemId) ?? preset?.item ?? null;
  const note = notes.find((row) => row.id === noteId) ?? preset?.note ?? null;
  const title = kind === "ANNOUNCEMENT" ? (note?.title || "Store announcement") : (item?.title || "New arrival");
  const byline = kind === "ANNOUNCEMENT" ? (note?.body || "") : (item?.author || "");
  const heading = kind === "STAFF_PICK" ? "Staff pick" : kind === "ANNOUNCEMENT" ? "Store note" : "New arrival";

  useEffect(() => {
    setCaption(defaultCaption({ kind, storeName, title, author: kind === "ANNOUNCEMENT" ? null : item?.author, detail: kind === "ANNOUNCEMENT" ? note?.body : null }));
  }, [kind, storeName, title, item?.author, note?.body]);

  useEffect(() => {
    if (canvasRef.current) drawCard(canvasRef.current, { storeName, heading, title, byline, address });
  }, [storeName, heading, title, byline, address]);

  async function handoff(target: "META" | "FACEBOOK" | "X") {
    try {
      const response = await fetch(`/api/social/drafts?${storeQuery}`, {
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
      if (canvasRef.current) {
        const link = document.createElement("a");
        link.download = "cypressbound-share-card.png";
        link.href = canvasRef.current.toDataURL("image/png");
        link.click();
      }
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
        <p className="muted">Make a Cypress Green and Warm Gold card on this device, edit the caption, then hand a draft to Meta Business Suite, Facebook, or X. Nothing posts until you approve it there.</p>
        <div className="toolbar">
          <button className={kind === "NEW_ARRIVAL" ? "btn primary" : "btn"} type="button" onClick={() => setKind("NEW_ARRIVAL")}>Share New Arrival</button>
          <button className={kind === "STAFF_PICK" ? "btn primary" : "btn"} type="button" onClick={() => setKind("STAFF_PICK")}>Staff Pick</button>
          <button className={kind === "ANNOUNCEMENT" ? "btn primary" : "btn"} type="button" onClick={() => setKind("ANNOUNCEMENT")}>Announcement</button>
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
