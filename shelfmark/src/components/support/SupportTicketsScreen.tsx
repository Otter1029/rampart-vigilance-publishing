// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { csrfFetch } from "@/lib/csrf-fetch";
import { SUPPORT_AREAS } from "@/lib/support-copy";
import { useCallback, useEffect, useRef, useState } from "react";

type Ticket = {
  id: string;
  ticket_number: string;
  ticket_label?: string;
  title: string;
  description: string;
  severity: "BLOCKER" | "MAJOR" | "MINOR";
  area: string;
  status: "OPEN" | "TRIAGED" | "FIXED" | "VERIFIED";
  triage_notes: string | null;
  support_team_tag: "T1" | "T2" | "T3" | null;
  attachment_name: string | null;
  attachment_mime: string | null;
  attachment_data: string | null;
  context_store_name: string | null;
  context_route: string | null;
  context_role: string | null;
  context_viewport: string | null;
  context_app_version: string | null;
  context_offline_queue: number;
  created_by_name: string | null;
  created_at: string;
};

const STATUS_COPY: Record<Ticket["status"], string> = {
  OPEN: "Open — waiting for support to look at it",
  TRIAGED: "Triaged — support is working on it",
  FIXED: "Fixed — please confirm it works on your side",
  VERIFIED: "Verified — the store confirmed the fix",
};

const SEVERITY_COPY: Record<Ticket["severity"], string> = {
  BLOCKER: "Blocker",
  MAJOR: "Major",
  MINOR: "Minor",
};

const TEAM_COPY: Record<NonNullable<Ticket["support_team_tag"]>, string> = {
  T1: "Counter / How-To (T1)",
  T2: "Square / Data / Exports (T2)",
  T3: "App Bug (T3)",
};

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await csrfFetch(path, { ...init, cache: "no-store", headers: { "content-type": "application/json", ...(init?.headers ?? {}) } });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}

function ticketMatchesFilters(ticket: Ticket, status: string, severity: string, area: string): boolean {
  if (status !== "ALL" && String(ticket.status).toUpperCase() !== status) return false;
  if (severity !== "ALL" && String(ticket.severity).toUpperCase() !== severity) return false;
  if (area !== "ALL" && ticket.area !== area) return false;
  return true;
}

export function SupportTicketsScreen({
  storeQuery,
  role,
  refreshKey,
  onError,
}: {
  storeQuery: string;
  role: string;
  refreshKey: number;
  onError: (value: string) => void;
}) {
  const manager = role === "OWNER" || role === "CO_OWNER_MANAGER";
  const [status, setStatus] = useState("ALL");
  const [severity, setSeverity] = useState("ALL");
  const [area, setArea] = useState("ALL");
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [selected, setSelected] = useState<Ticket | null>(null);
  const [notes, setNotes] = useState("");
  const [teamTag, setTeamTag] = useState("");
  const [nextStatus, setNextStatus] = useState<Ticket["status"]>("OPEN");
  const loadSeq = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++loadSeq.current;
    const params = new URLSearchParams(storeQuery);
    if (status !== "ALL") params.set("status", status);
    if (severity !== "ALL") params.set("severity", severity);
    if (area !== "ALL") params.set("area", area);
    const data = await api<{ tickets: Ticket[] }>(`/api/support-tickets?${params.toString()}`);
    let rows = data.tickets ?? [];
    const filteredOnServer = status !== "ALL" || severity !== "ALL" || area !== "ALL";
    if (filteredOnServer && rows.length === 0) {
      const all = await api<{ tickets: Ticket[] }>(`/api/support-tickets?${storeQuery}`);
      rows = all.tickets ?? [];
    }
    if (requestId !== loadSeq.current) return;
    setTickets(rows.filter((ticket) => ticketMatchesFilters(ticket, status, severity, area)));
  }, [area, severity, status, storeQuery]);

  useEffect(() => {
    load().catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not load support tickets."));
  }, [load, onError, refreshKey]);

  async function openTicket(id: string) {
    try {
      const data = await api<{ ticket: Ticket }>(`/api/support-tickets/${id}?${storeQuery}`);
      setSelected(data.ticket);
      setNotes(data.ticket.triage_notes || "");
      setTeamTag(data.ticket.support_team_tag || "");
      setNextStatus(data.ticket.status);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not open that ticket.");
    }
  }

  async function saveManager() {
    if (!selected) return;
    try {
      const data = await api<{ ticket: Ticket }>(`/api/support-tickets/${selected.id}?${storeQuery}`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus, triage_notes: notes, support_team_tag: teamTag || null }),
      });
      setSelected(data.ticket);
      await load();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not update that ticket.");
    }
  }

  async function confirmFixed() {
    if (!selected) return;
    try {
      const data = await api<{ ticket: Ticket }>(`/api/support-tickets/${selected.id}?${storeQuery}`, {
        method: "PATCH",
        body: JSON.stringify({ confirm_fixed: true }),
      });
      setSelected(data.ticket);
      await load();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not confirm that ticket.");
    }
  }

  return (
    <div className="support-screen">
      <section className="card">
        <h2>Support Tickets</h2>
        <p className="muted">Track problems and questions for this store. Open a ticket to see notes from support.</p>
        <div className="toolbar support-filters" role="group" aria-label="Filter by status">
          {["ALL", "OPEN", "TRIAGED", "FIXED", "VERIFIED"].map((value) => (
            <button key={value} className={status === value ? "btn primary" : "btn"} type="button" onClick={() => setStatus(value)}>
              {value === "ALL" ? "All" : value[0] + value.slice(1).toLowerCase()}
            </button>
          ))}
        </div>
        <div className="toolbar support-filters" role="group" aria-label="Filter by urgency">
          {["ALL", "BLOCKER", "MAJOR", "MINOR"].map((value) => (
            <button key={value} className={severity === value ? "btn primary" : "btn"} type="button" onClick={() => setSeverity(value)}>
              {value === "ALL" ? "All" : value[0] + value.slice(1).toLowerCase()}
            </button>
          ))}
        </div>
        <label className="field">Area
          <select value={area} onChange={(event) => setArea(event.target.value)}>
            <option value="ALL">All areas</option>
            {SUPPORT_AREAS.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </label>
        {tickets.length === 0 ? (
          <p className="muted">No support tickets yet. If anything gets in your way, click Report a Bug / Support from any screen.</p>
        ) : (
          <ul className="support-list">
            {tickets.map((ticket) => (
              <li key={ticket.id}>
                <button className="support-row" type="button" onClick={() => { void openTicket(ticket.id); }}>
                  <strong>{ticket.ticket_label || `#${ticket.ticket_number}`}</strong>
                  <span>{ticket.title}</span>
                  <span className="muted">{SEVERITY_COPY[ticket.severity]} · {STATUS_COPY[ticket.status]}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      {selected ? (
        <div className="drawer-backdrop" onClick={() => setSelected(null)}>
          <aside className="drawer support-drawer" onClick={(event) => event.stopPropagation()} aria-label="Support ticket details">
            <h2>{selected.ticket_label || `#${selected.ticket_number}`}</h2>
            <p><strong>{selected.title}</strong></p>
            <p>{selected.description}</p>
            <p className="muted">{SEVERITY_COPY[selected.severity]} · {selected.area}</p>
            <p>{STATUS_COPY[selected.status]}</p>
            <div className="support-context">
              <p><strong>Store:</strong> {selected.context_store_name}</p>
              <p><strong>Screen:</strong> {selected.context_route}</p>
              <p><strong>Role:</strong> {(selected.context_role || "").replaceAll("_", " ")}</p>
              <p><strong>Screen size:</strong> {selected.context_viewport || "Not noted"}</p>
              <p><strong>App version:</strong> {selected.context_app_version || "Not noted"}</p>
              {selected.context_offline_queue > 0 ? <p><strong>Offline queue:</strong> {selected.context_offline_queue}</p> : null}
              <p><strong>Sent by:</strong> {selected.created_by_name || "Team member"}</p>
            </div>
            {selected.attachment_data ? (
              <div className="support-attachment">
                <p><strong>Attachment:</strong> {selected.attachment_name}</p>
                {selected.attachment_mime?.startsWith("image/") ? (
                  // Ticket screenshots are stored as validated data URLs for this store.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={selected.attachment_data} alt={selected.attachment_name || "Ticket attachment"} />
                ) : (
                  <a className="btn" href={selected.attachment_data} download={selected.attachment_name || "attachment.pdf"}>Download PDF</a>
                )}
              </div>
            ) : null}
            {manager ? (
              <>
                <label className="field span">Support & Fix Notes
                  <textarea value={notes} onChange={(event) => setNotes(event.target.value)} rows={4} />
                </label>
                <label className="field">Support team
                  <select value={teamTag} onChange={(event) => setTeamTag(event.target.value)}>
                    <option value="">Not tagged yet</option>
                    <option value="T1">Counter / How-To (T1)</option>
                    <option value="T2">Square / Data / Exports (T2)</option>
                    <option value="T3">App Bug (T3)</option>
                  </select>
                </label>
                <label className="field">Status
                  <select value={nextStatus} onChange={(event) => setNextStatus(event.target.value as Ticket["status"])}>
                    <option value="OPEN">Open</option>
                    <option value="TRIAGED">Triaged</option>
                    <option value="FIXED">Fixed</option>
                    <option value="VERIFIED">Verified</option>
                  </select>
                </label>
                <button className="btn primary" type="button" onClick={() => { void saveManager(); }}>Save ticket updates</button>
              </>
            ) : (
              <>
                <h3>Support & Fix Notes</h3>
                <p>{selected.triage_notes || "Support has not added notes yet."}</p>
                {selected.support_team_tag ? <p className="muted">{TEAM_COPY[selected.support_team_tag]}</p> : null}
              </>
            )}
            {selected.status === "FIXED" ? (
              <button className="btn primary" type="button" onClick={() => { void confirmFixed(); }}>Confirm Fixed</button>
            ) : null}
            <button className="btn" type="button" onClick={() => setSelected(null)}>Close</button>
          </aside>
        </div>
      ) : null}
    </div>
  );
}
