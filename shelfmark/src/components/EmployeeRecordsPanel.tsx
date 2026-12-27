// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { csrfFetch } from "@/lib/csrf-fetch";
import { useEffect, useState } from "react";

type RecordRow = {
  id: string;
  record_type: string;
  title: string;
  notes: string | null;
  document_name: string | null;
};

const TYPE_LABEL: Record<string, string> = {
  onboarding: "Onboarding",
  hr_document: "HR document",
  note: "Note",
  certification: "Certification",
  emergency_contact: "Emergency contact",
  review: "Review",
};

export function EmployeeRecordsPanel({
  storeQuery,
  membershipId,
  personName,
  onClose,
  onError,
}: {
  storeQuery: string;
  membershipId: string;
  personName: string;
  onClose: () => void;
  onError: (value: string) => void;
}) {
  const [records, setRecords] = useState<RecordRow[]>([]);
  const [recordType, setRecordType] = useState("note");
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [pendingDelete, setPendingDelete] = useState("");
  const [notice, setNotice] = useState("");

  async function load() {
    const response = await csrfFetch(`/api/v1/staff/employee-records?${storeQuery}&membership_id=${encodeURIComponent(membershipId)}`);
    const data = await response.json().catch(() => ({})) as { records?: RecordRow[]; error?: string };
    if (!response.ok) throw new Error(data.error || "Could not load employee records.");
    setRecords(data.records ?? []);
  }

  useEffect(() => {
    load().catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not load employee records."));
  }, [membershipId, storeQuery]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <section className="employee-records" aria-label={`Employee records for ${personName}`}>
      <div className="toolbar">
        <h3>Employee records</h3>
        <button className="btn" type="button" onClick={onClose}>Close records</button>
      </div>
      <p className="muted">Onboarding papers, HR documents, notes, certifications, emergency contacts, and reviews stay with owners and managers.</p>
      <ul>
        {records.map((record) => (
          <li key={record.id}>
            <strong>{record.title}</strong> · {TYPE_LABEL[record.record_type] || "Record"}
            {record.notes ? <p>{record.notes}</p> : null}
            {record.document_name ? (
              <a className="btn" href={`/api/v1/staff/employee-records/${record.id}/download?${storeQuery}`}>Download {record.document_name}</a>
            ) : null}
            {pendingDelete === record.id ? (
              <span>
                {" "}
                <button className="btn" type="button" onClick={() => {
                  void csrfFetch(`/api/v1/staff/employee-records/${record.id}?${storeQuery}`, { method: "DELETE" })
                    .then(async (response) => {
                      const data = await response.json().catch(() => ({})) as { error?: string };
                      if (!response.ok) throw new Error(data.error || "Could not remove that record.");
                      setPendingDelete("");
                      setNotice("Record removed.");
                      await load();
                    })
                    .catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not remove that record."));
                }}>Yes, remove this record</button>
                <button className="btn" type="button" onClick={() => setPendingDelete("")}>Keep it</button>
              </span>
            ) : (
              <button className="btn" type="button" onClick={() => setPendingDelete(record.id)}>Remove</button>
            )}
          </li>
        ))}
      </ul>
      <div className="fields">
        <label className="field">Record type
          <select value={recordType} onChange={(event) => setRecordType(event.target.value)}>
            {Object.entries(TYPE_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label className="field">Title<input value={title} onChange={(event) => setTitle(event.target.value)} /></label>
        <label className="field span">Notes<textarea value={notes} rows={3} onChange={(event) => setNotes(event.target.value)} /></label>
        <label className="field span">File (PDF, photo, or text, up to 5 MB)
          <input type="file" accept="application/pdf,image/png,image/jpeg,image/webp,text/plain" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
        </label>
      </div>
      <button className="btn primary" type="button" onClick={() => {
        const body = new FormData();
        body.set("membership_id", membershipId);
        body.set("record_type", recordType);
        body.set("title", title);
        body.set("notes", notes);
        if (file) body.set("document", file);
        void csrfFetch(`/api/v1/staff/employee-records?${storeQuery}`, { method: "POST", body })
          .then(async (response) => {
            const data = await response.json().catch(() => ({})) as { error?: string };
            if (!response.ok) throw new Error(data.error || "Could not save that record.");
            setTitle("");
            setNotes("");
            setFile(null);
            setNotice("Record saved.");
            await load();
          })
          .catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not save that record."));
      }}>Save record</button>
      {notice ? <p className="banner match" role="status">{notice}</p> : null}
    </section>
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
