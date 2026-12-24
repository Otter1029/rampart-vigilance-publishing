// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { csrfFetch } from "@/lib/csrf-fetch";
import { useEffect, useState } from "react";

type Clerk = { user_sub: string; display_name: string; role: string; locked: boolean };

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await csrfFetch(path, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
  });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}

export function ClerkSwitchModal({
  storeQuery,
  open,
  onClose,
  onSwitched,
  onError,
}: {
  storeQuery: string;
  open: boolean;
  onClose: () => void;
  onSwitched: (clerk: { display_name: string; role: string }) => void;
  onError: (value: string) => void;
}) {
  const [clerks, setClerks] = useState<Clerk[]>([]);
  const [userSub, setUserSub] = useState("");
  const [pin, setPin] = useState("");

  useEffect(() => {
    if (!open) return;
    api<{ clerks: Clerk[] }>(`/api/v1/staff/pins/verify?${storeQuery}`)
      .then((data) => {
        setClerks(data.clerks);
        setUserSub(data.clerks[0]?.user_sub ?? "");
      })
      .catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not load staff PINs."));
  }, [open, onError, storeQuery]);

  if (!open) return null;

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer clerk-switch-modal" onClick={(event) => event.stopPropagation()} aria-label="Switch clerk">
        <h2>Switch clerk</h2>
        <p className="muted">Enter the staff PIN for this counter. The signed-in store account stays the same.</p>
        <label className="field">Clerk
          <select value={userSub} onChange={(event) => setUserSub(event.target.value)}>
            {clerks.map((clerk) => (
              <option key={clerk.user_sub} value={clerk.user_sub}>{clerk.display_name}{clerk.locked ? " (locked)" : ""}</option>
            ))}
          </select>
        </label>
        <label className="field">Staff PIN
          <input inputMode="numeric" value={pin} onChange={(event) => setPin(event.target.value)} />
        </label>
        <div className="toolbar">
          <button className="btn primary" type="button" onClick={() => {
            api<{ clerk: { display_name: string; role: string } }>(`/api/v1/staff/pins/verify?${storeQuery}`, {
              method: "POST",
              body: JSON.stringify({ user_sub: userSub, pin }),
            }).then((data) => {
              onSwitched(data.clerk);
              setPin("");
              onClose();
            }).catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not switch clerk."));
          }}>Switch clerk</button>
          <button className="btn" type="button" onClick={onClose}>Cancel</button>
        </div>
      </aside>
    </div>
  );
}
