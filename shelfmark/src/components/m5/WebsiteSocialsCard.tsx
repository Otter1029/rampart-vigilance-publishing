// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { csrfFetch } from "@/lib/csrf-fetch";
import { useEffect, useState } from "react";
import { CHANNEL_KINDS, CHANNEL_LABELS, type ChannelKind } from "@/lib/channel-kinds";

type Channel = {
  id: string;
  kind: ChannelKind;
  label: string;
  url: string;
  is_public: boolean;
  is_enabled: boolean;
};

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await csrfFetch(path, { ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) } });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}

export function WebsiteSocialsCard({ storeQuery, onError }: { storeQuery: string; onError: (value: string) => void }) {
  const [channels, setChannels] = useState<Channel[]>([]);
  const [drafts, setDrafts] = useState<Record<string, { url: string; is_public: boolean; is_enabled: boolean }>>({});
  const [custom, setCustom] = useState({ label: "", url: "" });
  const [origins, setOrigins] = useState("");
  const [announcement, setAnnouncement] = useState({ kind: "EVENT", title: "", body: "" });
  const [notes, setNotes] = useState<Array<{ id: string; kind: string; title: string; body: string }>>([]);
  const [connector, setConnector] = useState({ provider: "BUFFER", secret: "", webhook_url: "", is_enabled: false });

  const reload = () => {
    api<{ channels: Channel[] }>(`/api/channels?${storeQuery}`)
      .then((data) => {
        setChannels(data.channels);
        const next: typeof drafts = {};
        for (const kind of CHANNEL_KINDS) {
          const row = data.channels.find((channel) => channel.kind === kind);
          next[kind] = {
            url: row?.url ?? "",
            is_public: row?.is_public ?? false,
            is_enabled: row?.is_enabled ?? false,
          };
        }
        setDrafts(next);
      })
      .catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not load website and social links."));
    api<{ announcements: Array<{ id: string; kind: string; title: string; body: string }> }>(`/api/announcements?${storeQuery}`)
      .then((data) => setNotes(data.announcements ?? []))
      .catch(() => undefined);
    api<{ allowed_origins?: string[] }>(`/api/embed-studio?${storeQuery}`)
      .then((data) => setOrigins((data.allowed_origins ?? []).join("\n")))
      .catch(() => undefined);
  };

  useEffect(() => { reload(); }, [storeQuery]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <section className="card">
      <h2>Website & Socials</h2>
      <p className="muted">Owners and managers can publish https links for the counter, customer portal, and storefront widgets. Instagram stays off until you add a link. javascript:, data:, and http:// are rejected.</p>
      <div className="fields">
        {CHANNEL_KINDS.filter((kind) => kind !== "CUSTOM").map((kind) => (
          <label key={kind} className="field span">
            {CHANNEL_LABELS[kind]}
            <input
              value={drafts[kind]?.url ?? ""}
              placeholder={kind === "INSTAGRAM" ? "Optional. Leave blank to keep Instagram off." : "https://"}
              onChange={(event) => setDrafts({ ...drafts, [kind]: { ...(drafts[kind] ?? { is_public: true, is_enabled: true }), url: event.target.value } })}
            />
            <span className="toolbar">
              <label><input type="checkbox" checked={drafts[kind]?.is_enabled ?? false} onChange={(event) => setDrafts({ ...drafts, [kind]: { ...(drafts[kind] ?? { url: "", is_public: true }), is_enabled: event.target.checked } })} /> Enabled</label>
              <label><input type="checkbox" checked={drafts[kind]?.is_public ?? false} onChange={(event) => setDrafts({ ...drafts, [kind]: { ...(drafts[kind] ?? { url: "", is_enabled: true }), is_public: event.target.checked } })} /> Public</label>
              <button className="btn" type="button" onClick={() => {
                const row = drafts[kind];
                if (!row?.url) return;
                api(`/api/channels?${storeQuery}`, { method: "PUT", body: JSON.stringify({ kind, url: row.url, is_public: row.is_public, is_enabled: row.is_enabled, label: CHANNEL_LABELS[kind] }) })
                  .then(() => reload())
                  .catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not save that link."));
              }}>Save</button>
            </span>
          </label>
        ))}
      </div>
      <h3>Custom https link</h3>
      <div className="fields">
        <label className="field">Label<input value={custom.label} onChange={(event) => setCustom({ ...custom, label: event.target.value })} /></label>
        <label className="field">URL<input value={custom.url} onChange={(event) => setCustom({ ...custom, url: event.target.value })} placeholder="https://" /></label>
      </div>
      <button className="btn" type="button" onClick={() => {
        api(`/api/channels?${storeQuery}`, { method: "PUT", body: JSON.stringify({ kind: "CUSTOM", label: custom.label || "Custom link", url: custom.url, is_public: true, is_enabled: true }) })
          .then(() => { setCustom({ label: "", url: "" }); reload(); })
          .catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not save that custom link."));
      }}>Add custom link</button>
      {channels.filter((channel) => channel.kind === "CUSTOM").map((channel) => (
        <p key={channel.id}><a href={channel.url} target="_blank" rel="noopener noreferrer">{channel.label}</a></p>
      ))}
      <h3>Approved websites</h3>
      <p className="muted">{"Only the owner can change which store websites may load the widgets. Make sure your store's website address is in your approved websites list."}</p>
      <label className="field span">Approved website addresses, one per line<textarea value={origins} onChange={(event) => setOrigins(event.target.value)} rows={3} /></label>
      <button className="btn" type="button" onClick={() => {
        api(`/api/widget-origins?${storeQuery}`, { method: "PATCH", body: JSON.stringify({ allowed_origins: origins.split(/\s+/).map((value) => value.trim()).filter(Boolean) }) })
          .then(() => reload())
          .catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not save widget origins."));
      }}>Save approved websites</button>
      <h3>Store announcements</h3>
      <div className="fields">
        <label className="field">Kind
          <select value={announcement.kind} onChange={(event) => setAnnouncement({ ...announcement, kind: event.target.value })}>
            <option value="CLOSURE">Closure</option>
            <option value="EVENT">Event</option>
            <option value="GENERAL">General</option>
          </select>
        </label>
        <label className="field">Title<input value={announcement.title} onChange={(event) => setAnnouncement({ ...announcement, title: event.target.value })} /></label>
        <label className="field span">Details<textarea value={announcement.body} onChange={(event) => setAnnouncement({ ...announcement, body: event.target.value })} rows={2} /></label>
      </div>
      <button className="btn" type="button" onClick={() => {
        api(`/api/announcements?${storeQuery}`, { method: "POST", body: JSON.stringify(announcement) })
          .then(() => { setAnnouncement({ kind: "EVENT", title: "", body: "" }); reload(); })
          .catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not save the announcement."));
      }}>Save announcement</button>
      {notes.map((note) => <p key={note.id}>{note.kind} · {note.title}</p>)}
      <h3>Draft-only Buffer or webhook slot</h3>
      <p className="muted">Optional bring-your-own connector. Only the owner can save it. New connectors stay off until the owner enables them. Secrets are encrypted. CypressBound stores drafts only and never auto-posts.</p>
      <div className="fields">
        <label className="field">Provider
          <select value={connector.provider} onChange={(event) => setConnector({ ...connector, provider: event.target.value })}>
            <option value="BUFFER">Buffer</option>
            <option value="WEBHOOK">Webhook</option>
          </select>
        </label>
        <label className="field">Webhook URL<input value={connector.webhook_url} onChange={(event) => setConnector({ ...connector, webhook_url: event.target.value })} placeholder="https://" /></label>
        <label className="field span">Token<input type="password" value={connector.secret} onChange={(event) => setConnector({ ...connector, secret: event.target.value })} /></label>
        <label className="field"><span><input type="checkbox" checked={connector.is_enabled} onChange={(event) => setConnector({ ...connector, is_enabled: event.target.checked })} /> Enable draft slot</span></label>
      </div>
      <button className="btn" type="button" onClick={() => {
        api(`/api/social/connectors?${storeQuery}`, { method: "PATCH", body: JSON.stringify({ ...connector, draft_only_locked: true, is_enabled: connector.is_enabled }) })
          .then(() => onError("Draft-only connector saved. Auto-posting stays locked off."))
          .catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not save the connector."));
      }}>Save draft-only connector</button>
    </section>
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
