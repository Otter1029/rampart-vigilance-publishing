// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { csrfFetch } from "@/lib/csrf-fetch";
import { listPendingScans, pendingCount } from "@/lib/device-adapters/offline-queue";
import { APP_VERSION, SUPPORT_AREAS, screenLabel, suggestedAreaForScreen } from "@/lib/support-copy";
import { supportSecretWarning } from "@/lib/support-pii";
import { useEffect, useMemo, useRef, useState } from "react";

const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED = new Set(["image/png", "image/jpeg", "application/pdf"]);

type Created = { ticket_number: string; ticket_label?: string };

export function SupportTicketModal({
  open,
  storeId,
  storeQuery,
  storeName,
  role,
  screen,
  timezone,
  onClose,
  onCreated,
  onError,
}: {
  open: boolean;
  storeId: string;
  storeQuery: string;
  storeName: string;
  role: string;
  screen: string;
  timezone: string;
  onClose: () => void;
  onCreated: (ticketLabel: string) => void;
  onError: (value: string) => void;
}) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [severity, setSeverity] = useState<"BLOCKER" | "MAJOR" | "MINOR" | "">("");
  const [area, setArea] = useState(suggestedAreaForScreen(screen));
  const [fileName, setFileName] = useState("");
  const [fileMime, setFileMime] = useState("");
  const [fileData, setFileData] = useState("");
  const [fileError, setFileError] = useState("");
  const [offlineQueue, setOfflineQueue] = useState(0);
  const [viewport, setViewport] = useState("");
  const [stamp, setStamp] = useState("");
  const [saving, setSaving] = useState(false);
  const openedAt = useRef(0);
  const warning = useMemo(() => supportSecretWarning(title, description), [title, description]);

  useEffect(() => {
    if (!open) return;
    openedAt.current = Date.now();
    setArea(suggestedAreaForScreen(screen));
    setViewport(`${window.innerWidth} × ${window.innerHeight}`);
    setStamp(new Date().toLocaleString("en-US", { timeZone: timezone || "America/Chicago" }));
    void listPendingScans(storeId)
      .then((rows) => setOfflineQueue(pendingCount(rows)))
      .catch(() => setOfflineQueue(0));
  }, [open, screen, storeId, timezone]);

  if (!open) return null;

  async function onFile(file: File | undefined) {
    setFileError("");
    setFileName("");
    setFileMime("");
    setFileData("");
    if (!file) return;
    if (!ALLOWED.has(file.type)) {
      setFileError("Attach a PNG, JPG, or PDF file.");
      return;
    }
    if (file.size > MAX_BYTES) {
      setFileError("That file is larger than 5 MB. Choose a smaller screenshot or PDF.");
      return;
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("Could not read that file."));
      reader.readAsDataURL(file);
    });
    setFileName(file.name);
    setFileMime(file.type);
    setFileData(dataUrl);
  }

  async function submit() {
    if (!title.trim() || !description.trim() || !severity) {
      onError("Add a short summary, what happened, and how urgent this is.");
      return;
    }
    setSaving(true);
    try {
      const response = await csrfFetch(`/api/support-tickets?${storeQuery}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim(),
          severity,
          area,
          attachment_name: fileName || undefined,
          attachment_mime: fileMime || undefined,
          attachment_data: fileData || undefined,
          context_route: screenLabel(screen),
          context_viewport: viewport,
          context_app_version: APP_VERSION,
          context_offline_queue: offlineQueue,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as { ticket?: Created; error?: string };
      if (!response.ok || !data.ticket) throw new Error(data.error || "Could not send the support ticket.");
      const label = data.ticket.ticket_label || `#${data.ticket.ticket_number}`;
      setTitle("");
      setDescription("");
      setSeverity("");
      setFileName("");
      setFileMime("");
      setFileData("");
      onCreated(label);
      onClose();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not send the support ticket.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="drawer-backdrop support-modal" onClick={() => { if (Date.now() - openedAt.current < 450) return; onClose(); }}>
      <aside className="drawer support-drawer" role="dialog" aria-labelledby="support-modal-title" onClick={(event) => event.stopPropagation()}>
        <h2 id="support-modal-title">Report a Problem or Ask for Help</h2>
        <p className="muted">{"Tell us what got in your way. We'll automatically note which page you're on so you don't have to type it."}</p>
        <p className="support-secret-reminder">Please never paste passwords, Square connection codes, or credit card numbers.</p>
        <div className="fields">
          <label className="field span">Short summary
            <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Example: Scanner beeped but didn't add the book" maxLength={160} />
          </label>
          <label className="field span">What happened?
            <textarea value={description} onChange={(event) => setDescription(event.target.value)} rows={4} />
          </label>
        </div>
        <fieldset className="support-urgency">
          <legend>How urgent is this?</legend>
          <label className={severity === "BLOCKER" ? "pill active" : "pill"}>
            <input type="radio" name="support-severity" checked={severity === "BLOCKER"} onChange={() => setSeverity("BLOCKER")} />
            Blocker — stops checkout or daily work
          </label>
          <label className={severity === "MAJOR" ? "pill active" : "pill"}>
            <input type="radio" name="support-severity" checked={severity === "MAJOR"} onChange={() => setSeverity("MAJOR")} />
            Major — slows work down but has a workaround
          </label>
          <label className={severity === "MINOR" ? "pill active" : "pill"}>
            <input type="radio" name="support-severity" checked={severity === "MINOR"} onChange={() => setSeverity("MINOR")} />
            Minor — small glitch or question
          </label>
        </fieldset>
        <label className="field">Area of the app
          <select value={area} onChange={(event) => setArea(event.target.value as typeof area)}>
            {SUPPORT_AREAS.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </label>
        <label className="field">Screenshot or file
          <input type="file" accept="image/png,image/jpeg,application/pdf" onChange={(event) => { void onFile(event.target.files?.[0]); }} />
        </label>
        {fileName ? <p className="muted">{fileName}</p> : null}
        {fileError ? <div className="banner" role="alert">{fileError}</div> : null}
        {warning ? <div className="banner" role="status">{warning}</div> : null}
        <div className="support-context" aria-label="Automatically noted details">
          <p><strong>Store:</strong> {storeName}</p>
          <p><strong>Current screen:</strong> {screenLabel(screen)}</p>
          <p><strong>Your role:</strong> {role.replaceAll("_", " ")}</p>
          <p><strong>Time:</strong> {stamp}</p>
          {offlineQueue > 0 ? <p><strong>Offline queue:</strong> {offlineQueue} waiting to sync</p> : null}
          <p><strong>Screen size:</strong> {viewport}</p>
          <p><strong>App version:</strong> {APP_VERSION}</p>
        </div>
        <div className="toolbar">
          <button className="btn primary" type="button" disabled={saving} onClick={() => { void submit(); }}>Send Support Ticket</button>
          <button className="btn" type="button" onClick={onClose}>Cancel</button>
        </div>
      </aside>
    </div>
  );
}
