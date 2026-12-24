// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { csrfFetch } from "@/lib/csrf-fetch";
import { useEffect, useState } from "react";
import { BRAND } from "@/lib/brand";
import { snippetForOrigin } from "@/lib/embed-origin";
import { PartnerOrderButtons } from "../m13/PartnerOrderButtons";

export function ChatPreviewScreen({ storeQuery, storeSlug, onError }: { storeQuery: string; storeSlug: string; onError: (value: string) => void }) {
  const [snippet, setSnippet] = useState("");
  const [publicKey, setPublicKey] = useState("");
  const [question, setQuestion] = useState("Do you have Lone Star?");
  const [answer, setAnswer] = useState("");
  const [cards, setCards] = useState<Array<{ catalogItemId: string; title: string; author: string | null; condition: string | null; availability: string; priceCents: number | null }>>([]);
  const [mode, setMode] = useState("deterministic");

  useEffect(() => {
    csrfFetch(`/api/widget-embed?${storeQuery}`)
      .then((res) => res.json())
      .then((data: { snippet?: string; publicKey?: string }) => {
        setSnippet(snippetForOrigin(data.snippet ?? "", window.location.origin));
        setPublicKey(data.publicKey ?? "");
      })
      .catch(() => onError("Could not load the embed snippet."));
  }, [storeQuery, onError]);

  useEffect(() => {
    if (!publicKey) return;
    const script = document.createElement("script");
    script.src = "/widget/v1/chat.js";
    script.async = true;
    script.dataset.storeSlug = storeSlug;
    script.dataset.publicKey = publicKey;
    document.body.appendChild(script);
    return () => { script.remove(); };
  }, [publicKey, storeSlug]);

  const ask = () => {
    csrfFetch(`/api/public/${storeSlug}/chat/sessions`, {
      method: "POST",
      headers: { "content-type": "application/json", [BRAND.publicKeyHeader]: publicKey },
    })
      .then((res) => res.json())
      .then((session: { session_id: string; session_token: string; mode: string }) => {
        setMode(session.mode);
        return csrfFetch(`/api/public/${storeSlug}/chat/sessions/${session.session_id}/messages`, {
          method: "POST",
          headers: { "content-type": "application/json", [BRAND.publicKeyHeader]: publicKey, "x-chat-session": session.session_token },
          body: JSON.stringify({ text: question }),
        }).then((res) => res.json());
      })
      .then((data: { reply?: string; error?: string; cards?: Array<{ catalogItemId: string; title: string; author: string | null; condition: string | null; availability: string; priceCents: number | null }> }) => {
        setAnswer(data.reply || data.error || "No reply.");
        setCards(data.cards ?? []);
      })
      .catch(() => onError("Could not reach the storefront assistant."));
  };

  return (
    <section className="card">
      <h2>Storefront assistant preview</h2>
      <p className="muted">Answers come from this store&apos;s public shelf list, hours, and fundraiser totals. Cost, margins, and customer records stay hidden. With no model key, the assistant stays in deterministic mode.</p>
      <p>Mode: {mode === "deterministic" ? "Deterministic, $0" : mode}</p>
      <label className="field">Ask a live question<input value={question} onChange={(event) => setQuestion(event.target.value)} /></label>
      <button className="btn primary" type="button" onClick={ask}>Ask the assistant</button>
      {answer ? <div className="receipt-box"><p>{answer}</p>{cards.map((card) => (
        <p key={card.catalogItemId}>{card.title}{card.author ? ` · ${card.author}` : ""}{card.condition ? ` · ${card.condition}` : ""} · {card.availability === "ON_SHELF" ? "In stock" : "Ask staff"}{card.priceCents != null ? ` · ${new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(card.priceCents / 100)}` : ""}</p>
      ))}
      {cards.some((card) => card.availability !== "ON_SHELF") || (answer && cards.length === 0) ? <PartnerOrderButtons storeQuery={storeQuery} /> : null}
      </div> : null}
      <PartnerOrderButtons storeQuery={storeQuery} />
      <h3>Embed snippet</h3>
      <textarea readOnly value={snippet} rows={3} style={{ width: "100%" }} />
      <button className="btn" type="button" onClick={() => navigator.clipboard.writeText(snippet)}>Copy embed tag</button>
      <p className="muted">The floating Ask button on this page is the same Shadow DOM widget a store website would load.</p>
    </section>
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
