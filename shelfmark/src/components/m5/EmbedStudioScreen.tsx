// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { csrfFetch } from "@/lib/csrf-fetch";
import { PartnerOrderButtons } from "../m13/PartnerOrderButtons";
import { useEffect, useState } from "react";

type Studio = {
  storeSlug: string;
  role?: string;
  publicKey: string | null;
  origin: string;
  snippets: { search: string; fundraiser: string; portal: string } | null;
  platforms: { wix: string; squarespace: string; wordpress: string; html: string };
};

export function EmbedStudioScreen({ storeQuery, storeSlug, onError }: { storeQuery: string; storeSlug: string; onError: (value: string) => void }) {
  const [studio, setStudio] = useState<Studio | null>(null);
  const [kind, setKind] = useState<"search" | "fundraiser" | "portal">("search");
  const [platform, setPlatform] = useState<"wix" | "squarespace" | "wordpress" | "html">("wix");

  useEffect(() => {
    csrfFetch(`/api/embed-studio?${storeQuery}`)
      .then((res) => res.json())
      .then((data: Studio) => {
        const live = window.location.origin;
        if (live && data.origin && data.origin !== live) {
          const rewrite = (value: string) => value.replaceAll(data.origin, live);
          setStudio({
            ...data,
            origin: live,
            snippets: data.snippets ? {
              search: rewrite(data.snippets.search),
              fundraiser: rewrite(data.snippets.fundraiser),
              portal: rewrite(data.snippets.portal),
            } : null,
          });
          return;
        }
        setStudio(data);
      })
      .catch(() => onError("Could not load the embed studio."));
  }, [storeQuery, onError]);

  useEffect(() => {
    if (!studio?.publicKey) return;
    const current = document.getElementById("embed-live-preview");
    if (current) {
      const fresh = document.createElement("div");
      fresh.id = "embed-live-preview";
      current.replaceWith(fresh);
    }
    const file = kind === "search" ? "search.js" : kind === "fundraiser" ? "fundraiser.js" : "portal.js";
    const script = document.createElement("script");
    script.src = `/widget/v1/${file}`;
    script.async = true;
    script.dataset.storeSlug = storeSlug;
    script.dataset.publicKey = studio.publicKey;
    script.dataset.target = "embed-live-preview";
    document.body.appendChild(script);
    return () => {
      script.remove();
      const host = document.getElementById("embed-live-preview");
      if (!host) return;
      const fresh = document.createElement("div");
      fresh.id = "embed-live-preview";
      host.replaceWith(fresh);
    };
  }, [kind, storeSlug, studio?.publicKey]);

  const owner = studio?.role === "OWNER" || studio?.role === "CO_OWNER_MANAGER";
  const snippet = studio?.snippets?.[kind]
    ?? (owner ? "The embed code could not be loaded. Refresh this page and try again." : "Ask an owner or manager to copy the embed. Clerks can preview the widgets here.");

  return (
    <div className="grid-2">
      <section className="card">
        <h2>Website Embeds Studio</h2>
        <p className="muted">{"Copy a ready-to-paste embed code for Wix, Squarespace, WordPress, or plain HTML. It loads fast and won't clash with your site's styling."}</p>
        <div className="toolbar">
          {(["search", "fundraiser", "portal"] as const).map((id) => (
            <button key={id} className={kind === id ? "btn primary" : "btn"} type="button" onClick={() => setKind(id)}>
              {id === "search" ? "In-stock search" : id === "fundraiser" ? "Fundraiser" : "Customer portal"}
            </button>
          ))}
        </div>
        <div className="toolbar">
          {(["wix", "squarespace", "wordpress", "html"] as const).map((id) => (
            <button key={id} className={platform === id ? "btn primary" : "btn"} type="button" onClick={() => setPlatform(id)}>{id === "html" ? "HTML" : id[0].toUpperCase() + id.slice(1)}</button>
          ))}
        </div>
        <p className="muted">{studio?.platforms[platform]}</p>
        <textarea readOnly value={snippet} rows={5} style={{ width: "100%" }} />
        <button className="btn primary" type="button" onClick={() => navigator.clipboard.writeText(snippet)}>Copy snippet</button>
      </section>
      <section className="card wix-preview">
        <h2>Wix preview</h2>
        <p className="muted">{"This is the same widget a Wix HTML block would load. Make sure your store's website address is in your approved websites list."}</p>
        <div className="wix-chrome">
          <div className="wix-bar">Wix · storefront preview</div>
          <div id="embed-live-preview" />
        </div>
        <PartnerOrderButtons storeQuery={storeQuery} />
      </section>
    </div>
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
