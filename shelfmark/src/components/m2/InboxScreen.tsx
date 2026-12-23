// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { useEffect, useState } from "react";
import { INQUIRY_CATEGORY, INQUIRY_CHANNEL, INQUIRY_STATUS } from "@/lib/ui-labels";

type Inquiry = {
  id: string;
  inquiry_number: string;
  channel: string;
  category: string;
  status: string;
  contact_name: string | null;
  subject: string | null;
  last_message?: string | null;
  created_at: string;
  wishlist_id: string | null;
};

type Message = { id: string; sender_type: string; body: string; visibility: string; created_at: string };

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, { ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) } });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(data.error || "Request failed");
  return data;
}

export function InboxScreen({ storeQuery, onError }: { storeQuery: string; onError: (value: string) => void }) {
  const [items, setItems] = useState<Inquiry[]>([]);
  const [filter, setFilter] = useState("open");
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<{ inquiry: Inquiry; messages: Message[]; wishlist: { request_id: string; title: string; status: string } | null } | null>(null);
  const [reply, setReply] = useState("");
  const [notice, setNotice] = useState("");

  const load = () => {
    const status = filter === "escalated" ? "ESCALATED" : filter === "resolved" ? "RESOLVED" : "";
    api<{ items: Inquiry[] }>(`/api/inquiries?${storeQuery}&status=${status}&q=${encodeURIComponent(q)}`)
      .then((data) => {
        const rows = filter === "open" ? data.items.filter((row) => row.status !== "RESOLVED" && row.status !== "SPAM") : data.items;
        const holds = filter === "holds" ? rows.filter((row) => row.category === "STOCK_LOOKUP" || row.wishlist_id) : rows;
        const special = filter === "special" ? holds.filter((row) => row.category === "SPECIAL_ORDER") : holds;
        setItems(special);
        if (!selected && special[0]) setSelected(special[0].id);
      })
      .catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not load the inbox."));
  };

  useEffect(() => { load(); }, [storeQuery, filter, q]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!selected) { setDetail(null); return; }
    openDetail(selected);
  }, [selected, storeQuery]); // eslint-disable-line react-hooks/exhaustive-deps

  const openDetail = (id: string) => {
    api<{ inquiry: Inquiry; messages: Message[]; wishlist: { request_id: string; title: string; status: string } | null }>(`/api/inquiries/${id}?${storeQuery}`)
      .then(setDetail)
      .catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not open that inquiry."));
  };

  const act = (path: string, body: unknown, notice: string) => {
    api(path, { method: path.includes("/messages") || path.endsWith("/link") ? "POST" : "PATCH", body: JSON.stringify(body ?? {}) })
      .then(() => { setNotice(notice); load(); if (selected) openDetail(selected); })
      .catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not update the inquiry."));
  };

  return (
    <div className="inbox-grid">
      <section className="card">
        <h2>Inquiries inbox</h2>
        <div className="toolbar">
          {[["open", "All open"], ["escalated", "Escalated"], ["holds", "Holds"], ["special", "Special orders"], ["resolved", "Resolved"]].map(([id, label]) => (
            <button key={id} className={filter === id ? "btn primary" : "btn"} type="button" onClick={() => setFilter(id)}>{label}</button>
          ))}
        </div>
        <input className="search-wide" value={q} onChange={(event) => setQ(event.target.value)} placeholder="Search name, phone, email, or title" />
        {items.length === 0 ? <p className="muted">All caught up — new website chats, hold requests, and special orders will appear here.</p> : null}
        <ul className="request-list">
          {items.map((item) => (
            <li key={item.id}>
              <button className={selected === item.id ? "inquiry-row selected" : "inquiry-row"} type="button" onClick={() => setSelected(item.id)}>
                <strong>{item.contact_name || "Guest visitor"}</strong>
                <span className="pill">{INQUIRY_CHANNEL[item.channel] ?? "Inquiry"}</span>
                {item.status === "ESCALATED" ? <span className="pill pill-canceled">Escalated</span> : null}
                <div className="muted">{item.subject || item.last_message || item.inquiry_number}</div>
              </button>
            </li>
          ))}
        </ul>
      </section>
      <section className="card">
        {!detail ? <p className="muted">Choose a thread to reply, confirm a hold, or open a special order.</p> : (
          <>
            <h2>{detail.inquiry.inquiry_number}</h2>
            <p>{detail.inquiry.contact_name || "Guest visitor"} · {INQUIRY_CATEGORY[detail.inquiry.category] ?? "General"} · {INQUIRY_STATUS[detail.inquiry.status]}</p>
            <div className="receipt-box">
              <strong>Chat summary</strong>
              {(() => {
                const body = detail.messages[0]?.body || "";
                const marker = "\n\nTranscript summary:\n";
                const split = body.indexOf(marker);
                const customerMessage = (split >= 0 ? body.slice(0, split) : body).slice(0, 280) || "No transcript yet.";
                const transcript = split >= 0 ? body.slice(split + marker.length).trim() : "";
                return (
                  <>
                    <p>{customerMessage}</p>
                    {transcript ? (
                      <>
                        <strong>Transcript summary:</strong>
                        <p style={{ whiteSpace: "pre-wrap" }}>{transcript}</p>
                      </>
                    ) : null}
                  </>
                );
              })()}
              {detail.wishlist ? <p>Linked request {detail.wishlist.request_id}: {detail.wishlist.title}</p> : null}
            </div>
            {detail.messages.map((message) => {
              const marker = "\n\nTranscript summary:\n";
              const split = message.body.indexOf(marker);
              return (
                <div key={message.id}>
                  <p><strong>{message.sender_type === "STAFF" ? "Staff" : message.sender_type === "BOT" ? "Assistant" : "Customer"}:</strong> {split >= 0 ? message.body.slice(0, split) : message.body}</p>
                  {split >= 0 ? (
                    <>
                      <strong>Transcript summary:</strong>
                      <p style={{ whiteSpace: "pre-wrap" }}>{message.body.slice(split + marker.length)}</p>
                    </>
                  ) : null}
                </div>
              );
            })}
            <label className="field">Reply<textarea value={reply} onChange={(event) => setReply(event.target.value)} /></label>
            {notice ? <div className="banner match">{notice}</div> : null}
            <div className="toolbar">
              <button className="btn primary" type="button" onClick={() => act(`/api/inquiries/${detail.inquiry.id}/link?${storeQuery}`, { action: "hold", create_wishlist: { title: detail.inquiry.subject || "Hold request", customer_name: detail.inquiry.contact_name || "Guest", request_type: "NEW_SPECIAL_ORDER" } }, "Hold request linked. Staff still confirms pickup.")}>Confirm hold</button>
              <button className="btn" type="button" onClick={() => act(`/api/inquiries/${detail.inquiry.id}/link?${storeQuery}`, { create_wishlist: { title: detail.inquiry.subject || "Special order", customer_name: detail.inquiry.contact_name || "Guest", request_type: "NEW_SPECIAL_ORDER" } }, "Special order opened from this thread.")}>Create special order</button>
              <button className="btn" type="button" onClick={() => { if (!reply.trim()) return; act(`/api/inquiries/${detail.inquiry.id}/messages?${storeQuery}`, { body: reply, visibility: "CUSTOMER" }, "Reply saved as a staff draft. Nothing was emailed or texted."); setReply(""); }}>Reply</button>
              <button className="btn" type="button" onClick={() => act(`/api/inquiries/${detail.inquiry.id}?${storeQuery}`, { status: "RESOLVED" }, "Marked resolved. Reopen the thread if that was a mistake.")}>Resolve</button>
            </div>
            <p className="muted">Replies are saved for staff approval. Nothing is emailed or texted automatically.</p>
          </>
        )}
      </section>
    </div>
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
