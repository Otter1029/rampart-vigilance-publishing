// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { csrfFetch } from "@/lib/csrf-fetch";
import { deliveryNote, renderNewsletterPreviewHtml, type NewsletterBook, type NewsletterEvent } from "@/lib/newsletter-preview";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type Subscriber = {
  id: string;
  email: string;
  name: string | null;
  status: "SUBSCRIBED" | "UNSUBSCRIBED";
  source: string;
};

type Campaign = {
  id: string;
  subject: string;
  body_markdown: string;
  featured_item_ids: NewsletterBook[];
  featured_events: NewsletterEvent[];
  status: string;
  delivery_mode: string | null;
  recipient_count: number;
  sent_at: string | null;
  created_at: string;
  delivery_note?: string;
};

type CatalogItem = {
  id: string;
  title: string;
  author: string | null;
  retail_price_cents: number | null;
};

type StoreInfo = {
  slug: string;
  display_name: string;
  address: string;
  primary_hex: string;
  accent_hex: string;
  surface_hex: string;
  ink_hex: string;
};

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await csrfFetch(path, { ...init, cache: "no-store", headers: { "content-type": "application/json", ...(init?.headers ?? {}) } });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}

function money(cents: number | null): string {
  if (cents === null || cents === undefined) return "";
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
}

function when(value: string | null): string {
  if (!value) return "Not sent yet";
  return new Date(value).toLocaleString();
}

export function NewsletterScreen({
  storeQuery,
  role,
  storeName,
  address,
  branding,
  onError,
}: {
  storeQuery: string;
  role: string;
  storeName: string;
  address: string;
  branding: { primary_hex: string; accent_hex: string; surface_hex: string; ink_hex: string } | null;
  onError: (value: string) => void;
}) {
  const manager = role === "OWNER" || role === "CO_OWNER_MANAGER";
  const [tab, setTab] = useState<"builder" | "subscribers" | "history">("builder");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [draftId, setDraftId] = useState<string | null>(null);
  const [books, setBooks] = useState<NewsletterBook[]>([]);
  const [events, setEvents] = useState<NewsletterEvent[]>([]);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [bookQuery, setBookQuery] = useState("");
  const [eventTitle, setEventTitle] = useState("");
  const [eventDate, setEventDate] = useState("");
  const [eventNote, setEventNote] = useState("");
  const [subscribers, setSubscribers] = useState<Subscriber[]>([]);
  const [filter, setFilter] = useState<"ALL" | "SUBSCRIBED" | "UNSUBSCRIBED">("ALL");
  const [search, setSearch] = useState("");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [subscribedCount, setSubscribedCount] = useState(0);
  const [store, setStore] = useState<StoreInfo | null>(null);
  const [notice, setNotice] = useState("");
  const [previewHtml, setPreviewHtml] = useState("");
  const [confirmSend, setConfirmSend] = useState(false);
  const loadSeq = useRef(0);

  const colors = {
    primary: store?.primary_hex || branding?.primary_hex || "#173B2D",
    accent: store?.accent_hex || branding?.accent_hex || "#C59B27",
    surface: store?.surface_hex || branding?.surface_hex || "#F6F2E8",
    ink: store?.ink_hex || branding?.ink_hex || "#18221D",
  };

  const liveHtml = useMemo(() => renderNewsletterPreviewHtml({
    storeName: store?.display_name || storeName,
    address: store?.address || address,
    primary: colors.primary,
    accent: colors.accent,
    surface: colors.surface,
    ink: colors.ink,
    subject,
    body,
    books,
    events,
    unsubscribeUrl: `/api/public/${encodeURIComponent(store?.slug || "store")}/newsletter/unsubscribe?token=preview`,
  }), [address, body, books, colors.accent, colors.ink, colors.primary, colors.surface, events, store, storeName, subject]);

  const loadSubscribers = useCallback(async () => {
    const requestId = ++loadSeq.current;
    const params = new URLSearchParams(storeQuery);
    if (filter !== "ALL") params.set("status", filter);
    if (search.trim()) params.set("q", search.trim());
    const data = await api<{ subscribers: Subscriber[]; subscribed_count: number }>(`/api/newsletter/subscribers?${params.toString()}`);
    let rows = data.subscribers ?? [];
    if (filter !== "ALL" && rows.length === 0) {
      const all = await api<{ subscribers: Subscriber[] }>(`/api/newsletter/subscribers?${storeQuery}`);
      rows = all.subscribers ?? [];
    }
    if (requestId !== loadSeq.current) return;
    const q = search.trim().toLowerCase();
    setSubscribers(rows.filter((row) => {
      if (filter !== "ALL" && String(row.status).toUpperCase() !== filter) return false;
      if (!q) return true;
      return row.email.toLowerCase().includes(q) || (row.name || "").toLowerCase().includes(q);
    }));
    setSubscribedCount(data.subscribed_count ?? 0);
  }, [filter, search, storeQuery]);

  const loadCampaigns = useCallback(async () => {
    const data = await api<{ campaigns: Campaign[]; store: StoreInfo; subscribed_count: number }>(`/api/newsletter/campaigns?${storeQuery}`);
    setCampaigns(data.campaigns ?? []);
    setStore(data.store);
    setSubscribedCount(data.subscribed_count ?? 0);
  }, [storeQuery]);

  const loadCatalog = useCallback(async () => {
    const params = new URLSearchParams(storeQuery);
    if (bookQuery.trim()) params.set("q", bookQuery.trim());
    const data = await api<{ items: CatalogItem[] }>(`/api/catalog?${params.toString()}`);
    setCatalog((data.items ?? []).slice(0, 40));
  }, [bookQuery, storeQuery]);

  useEffect(() => {
    loadSubscribers().catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not load the subscriber list."));
  }, [loadSubscribers, onError]);

  useEffect(() => {
    loadCampaigns().catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not load newsletters."));
  }, [loadCampaigns, onError]);

  useEffect(() => {
    if (!manager) return;
    loadCatalog().catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not load books."));
  }, [loadCatalog, manager, onError]);

  async function addCounterSubscriber() {
    try {
      await api(`/api/newsletter/subscribers?${storeQuery}`, {
        method: "POST",
        body: JSON.stringify({ email, name }),
      });
      setEmail("");
      setName("");
      setNotice("Reader added to the newsletter list.");
      await loadSubscribers();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not add that reader.");
    }
  }

  async function syncProfiles() {
    try {
      const data = await api<{ added: number; skipped: number }>(`/api/newsletter/subscribers?${storeQuery}`, {
        method: "POST",
        body: JSON.stringify({ action: "sync" }),
      });
      setNotice(`Added ${data.added} opted-in customer${data.added === 1 ? "" : "s"}. Left ${data.skipped} already on the list or opted out.`);
      await loadSubscribers();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not sync customer profiles.");
    }
  }

  async function toggleSubscriber(row: Subscriber) {
    const next = row.status === "SUBSCRIBED" ? "UNSUBSCRIBED" : "SUBSCRIBED";
    try {
      const data = await api<{ subscriber: Subscriber; subscribed_count: number }>(`/api/newsletter/subscribers/${row.id}?${storeQuery}`, {
        method: "PATCH",
        body: JSON.stringify({ status: next }),
      });
      setSubscribers((current) => current
        .map((item) => item.id === row.id ? { ...item, status: data.subscriber.status } : item)
        .filter((item) => filter === "ALL" || item.status === filter));
      setSubscribedCount(data.subscribed_count);
      setNotice(next === "UNSUBSCRIBED" ? `${row.email} is unsubscribed.` : `${row.email} is subscribed again.`);
      await loadSubscribers();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not update that reader.");
    }
  }

  async function exportCsv() {
    try {
      const response = await csrfFetch(`/api/newsletter/subscribers/export?${storeQuery}`, { cache: "no-store" });
      if (!response.ok) {
        const data = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(data.error || "Could not export the subscribed list.");
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "newsletter-subscribed.csv";
      link.click();
      URL.revokeObjectURL(url);
      setNotice("Subscribed readers downloaded as a CSV file.");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not export the subscribed list.");
    }
  }

  function toggleBook(item: CatalogItem) {
    setBooks((current) => current.some((book) => book.id === item.id)
      ? current.filter((book) => book.id !== item.id)
      : [...current, { id: item.id, title: item.title, author: item.author, price_cents: item.retail_price_cents }]);
  }

  function addEvent() {
    if (!eventTitle.trim()) return;
    setEvents((current) => [...current, { title: eventTitle.trim(), date_text: eventDate.trim(), note: eventNote.trim() }]);
    setEventTitle("");
    setEventDate("");
    setEventNote("");
  }

  async function saveDraft() {
    try {
      const data = await api<{ campaign: Campaign }>(`/api/newsletter/campaigns?${storeQuery}`, {
        method: "POST",
        body: JSON.stringify({
          id: draftId,
          subject,
          body_markdown: body,
          featured_item_ids: books,
          featured_events: events,
        }),
      });
      setDraftId(data.campaign.id);
      setNotice("Draft saved.");
      await loadCampaigns();
      return data.campaign.id;
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not save that draft.");
      return null;
    }
  }

  async function sendNewsletter() {
    if (subscribedCount < 1) {
      onError("No one is opted in yet. Add a subscribed reader before sending.");
      return;
    }
    if (!confirmSend) {
      setConfirmSend(true);
      setNotice(`Send this newsletter to ${subscribedCount} subscribed reader${subscribedCount === 1 ? "" : "s"}? Tap Send Newsletter again to confirm.`);
      return;
    }
    setConfirmSend(false);
    const id = draftId || await saveDraft();
    if (!id) return;
    try {
      const data = await api<{ campaign: Campaign }>(`/api/newsletter/campaigns/${id}/send?${storeQuery}`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      setNotice(data.campaign.delivery_note || deliveryNote(data.campaign.delivery_mode));
      setDraftId(null);
      setSubject("");
      setBody("");
      setBooks([]);
      setEvents([]);
      setTab("history");
      await loadCampaigns();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not send that newsletter.");
    }
  }

  async function viewPreview(campaign: Campaign) {
    try {
      const data = await api<{ html: string }>(`/api/newsletter/campaigns?${storeQuery}&preview=${encodeURIComponent(campaign.id)}`);
      setPreviewHtml(data.html);
      setTab("history");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not open that preview.");
    }
  }

  return (
    <section className="newsletter-screen">
      <div className="newsletter-head">
        <div>
          <p className="eyebrow">Store newsletter</p>
          <h2>Newsletter</h2>
          <p className="muted">Write a note to readers who asked for store news. Every letter includes the shop address and a one-click unsubscribe link.</p>
        </div>
        <div className="newsletter-tabs" role="tablist" aria-label="Newsletter sections">
          <button className={tab === "builder" ? "active" : ""} type="button" onClick={() => setTab("builder")}>Write</button>
          <button className={tab === "subscribers" ? "active" : ""} type="button" onClick={() => setTab("subscribers")}>Subscribers</button>
          <button className={tab === "history" ? "active" : ""} type="button" onClick={() => setTab("history")}>Sent history</button>
        </div>
      </div>
      {notice ? <div className="banner match" role="status">{notice}</div> : null}

      {tab === "builder" ? (
        <div className="newsletter-layout">
          <div className="card newsletter-builder">
            <label>Subject line
              <input value={subject} onChange={(event) => setSubject(event.target.value)} placeholder="This weekend at the shop" />
            </label>
            <label>Message
              <textarea
                value={body}
                onChange={(event) => setBody(event.target.value)}
                rows={8}
                placeholder="Tell readers what is new on the shelves, a staff pick, or a thank-you after a busy Saturday."
              />
            </label>
            {manager ? (
              <>
                <h3>Featured books</h3>
                <p className="muted">Optional. Pick titles from this store&apos;s shelves.</p>
                <input value={bookQuery} onChange={(event) => setBookQuery(event.target.value)} placeholder="Search title or author" />
                <ul className="newsletter-catalog">
                  {catalog.map((item) => (
                    <li key={item.id}>
                      <button className={books.some((book) => book.id === item.id) ? "active" : ""} type="button" onClick={() => toggleBook(item)}>
                        <strong>{item.title}</strong>
                        <span>{item.author || "Author not listed"}{item.retail_price_cents != null ? ` · ${money(item.retail_price_cents)}` : ""}</span>
                      </button>
                    </li>
                  ))}
                </ul>
                <h3>Store events</h3>
                <div className="newsletter-event-form">
                  <input value={eventTitle} onChange={(event) => setEventTitle(event.target.value)} placeholder="Event name" />
                  <input value={eventDate} onChange={(event) => setEventDate(event.target.value)} placeholder="Date and time" />
                  <input value={eventNote} onChange={(event) => setEventNote(event.target.value)} placeholder="Short note" />
                  <button className="btn" type="button" onClick={addEvent}>Add event</button>
                </div>
                <ul className="newsletter-events">
                  {events.map((event, index) => (
                    <li key={`${event.title}-${index}`}>
                      <span>{event.title}{event.date_text ? ` · ${event.date_text}` : ""}</span>
                      <button className="btn" type="button" onClick={() => setEvents((current) => current.filter((_, itemIndex) => itemIndex !== index))}>Remove</button>
                    </li>
                  ))}
                </ul>
                <div className="newsletter-actions">
                  <button className="btn" type="button" onClick={() => { void saveDraft(); }}>Save Draft</button>
                  <button className="btn copper" type="button" onClick={() => { void sendNewsletter(); }}>{confirmSend ? "Confirm send" : "Send Newsletter"}</button>
                  <button className="btn" type="button" onClick={() => { void exportCsv(); }}>Export Subscribed CSV</button>
                </div>
                <p className="muted">{subscribedCount} subscribed reader{subscribedCount === 1 ? "" : "s"} will receive the next send.</p>
              </>
            ) : (
              <p className="muted">Ask an owner or manager to write and send the store newsletter. You can still add a reader at the counter.</p>
            )}
          </div>
          <div className="card newsletter-preview-card">
            <h3>Live preview</h3>
            <iframe className="newsletter-preview" title="Newsletter preview" srcDoc={liveHtml} />
          </div>
        </div>
      ) : null}

      {tab === "subscribers" ? (
        <div className="card">
          <div className="newsletter-add">
            <input value={email} onChange={(event) => setEmail(event.target.value)} placeholder="Reader email" />
            <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Name, if you have it" />
            <button className="btn copper" type="button" onClick={() => { void addCounterSubscriber(); }}>Add opted-in reader</button>
            {manager ? <button className="btn" type="button" onClick={() => { void syncProfiles(); }}>Add opted-in customers</button> : null}
            {manager ? <button className="btn" type="button" onClick={() => { void exportCsv(); }}>Export Subscribed CSV</button> : null}
          </div>
          <div className="newsletter-filters" role="group" aria-label="Subscriber filters">
            {(["ALL", "SUBSCRIBED", "UNSUBSCRIBED"] as const).map((value) => (
              <button key={value} className={filter === value ? "pill active" : "pill"} type="button" onClick={() => setFilter(value)}>
                {value === "ALL" ? "All" : value === "SUBSCRIBED" ? "Subscribed" : "Unsubscribed"}
              </button>
            ))}
          </div>
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search by email or name" />
          <ul className="newsletter-subscribers">
            {subscribers.map((row) => (
              <li key={row.id}>
                <div>
                  <strong>{row.name || row.email}</strong>
                  <span>{row.email}</span>
                  <span>{row.status === "SUBSCRIBED" ? "Subscribed" : "Unsubscribed"}</span>
                </div>
                <button className="btn" type="button" onClick={() => { void toggleSubscriber(row); }}>
                  {row.status === "SUBSCRIBED" ? "Unsubscribe" : "Subscribe again"}
                </button>
              </li>
            ))}
          </ul>
          {subscribers.length === 0 ? <p className="muted">No readers match this filter.</p> : null}
        </div>
      ) : null}

      {tab === "history" ? (
        <div className="card">
          <h3>Sent Campaign History</h3>
          <ul className="newsletter-history">
            {campaigns.map((campaign) => (
              <li key={campaign.id}>
                <div>
                  <strong>{campaign.subject}</strong>
                  <span>{when(campaign.sent_at || campaign.created_at)}</span>
                  <span>{campaign.recipient_count} reader{campaign.recipient_count === 1 ? "" : "s"}</span>
                  <span>{campaign.status}{campaign.delivery_mode ? ` · ${campaign.delivery_mode === "LOCAL_LOG" ? "Saved locally" : campaign.delivery_mode === "CSV_EXPORT" ? "CSV export" : "Email sender"}` : ""}</span>
                  <span>{campaign.delivery_note || deliveryNote(campaign.delivery_mode)}</span>
                </div>
                <button className="btn newsletter-preview-btn" type="button" onClick={() => { void viewPreview(campaign); }}>View preview</button>
              </li>
            ))}
          </ul>
          {campaigns.length === 0 ? <p className="muted">No newsletters saved yet.</p> : null}
          {previewHtml ? <iframe className="newsletter-preview" title="Saved newsletter preview" srcDoc={previewHtml} /> : null}
        </div>
      ) : null}
    </section>
  );
}
