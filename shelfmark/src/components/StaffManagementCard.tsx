// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { useEffect, useState } from "react";
import { csrfFetch } from "@/lib/csrf-fetch";

type Member = {
  user_sub: string;
  display_name: string;
  role: string;
  email: string | null;
  status: string;
  password_set: boolean;
};

const ROLE_LABEL: Record<string, string> = {
  OWNER: "Owner",
  CO_OWNER_MANAGER: "Manager",
  CLERK: "Clerk",
};

export function StaffManagementCard({ storeQuery, role, onError }: { storeQuery: string; role: string; onError: (value: string) => void }) {
  const manager = role === "OWNER" || role === "CO_OWNER_MANAGER";
  const [members, setMembers] = useState<Member[]>([]);
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [inviteRole, setInviteRole] = useState("CLERK");
  const [notice, setNotice] = useState("");
  const [password, setPassword] = useState("");

  async function load() {
    const response = await csrfFetch(`/api/staff?${storeQuery}`);
    const data = await response.json().catch(() => ({})) as { members?: Member[]; error?: string };
    if (!response.ok) throw new Error(data.error || "Could not load staff.");
    setMembers(data.members ?? []);
  }

  useEffect(() => {
    if (!manager) return;
    let cancelled = false;
    csrfFetch(`/api/staff?${storeQuery}`)
      .then(async (response) => {
        const data = await response.json().catch(() => ({})) as { members?: Member[]; error?: string };
        if (!response.ok) throw new Error(data.error || "Could not load staff.");
        if (!cancelled) setMembers(data.members ?? []);
      })
      .catch((err: unknown) => {
        if (!cancelled) onError(err instanceof Error ? err.message : "Could not load staff.");
      });
    return () => {
      cancelled = true;
    };
  }, [manager, storeQuery, onError]);

  if (!manager) return null;

  async function post(body: Record<string, unknown>) {
    const response = await csrfFetch(`/api/staff?${storeQuery}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await response.json().catch(() => ({})) as { error?: string; message?: string };
    if (!response.ok) throw new Error(data.error || "Could not update staff.");
    setNotice(data.message || "Staff list updated.");
    await load();
  }

  return (
    <section className="card staff-management-card">
      <h2>Staff sign-in</h2>
      <p className="muted">Add a manager or clerk by email. They set a password from the link we send. Clerks cannot change this list.</p>
      <div className="fields">
        <label className="field">Name<input value={displayName} onChange={(event) => setDisplayName(event.target.value)} /></label>
        <label className="field">Email<input value={email} onChange={(event) => setEmail(event.target.value)} /></label>
        <label className="field">Role
          <select value={inviteRole} onChange={(event) => setInviteRole(event.target.value)}>
            <option value="CLERK">Clerk</option>
            <option value="CO_OWNER_MANAGER">Manager</option>
          </select>
        </label>
      </div>
      <button className="btn copper" type="button" onClick={() => { void post({ action: "invite", email, display_name: displayName, role: inviteRole }).catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not invite that person.")); }}>
        Send invite
      </button>
      {notice ? <p className="banner match" role="status">{notice}</p> : null}
      <ul>
        {members.map((member) => (
          <li key={member.user_sub}>
            <strong>{member.display_name}</strong> · {ROLE_LABEL[member.role] || member.role}
            {member.email ? ` · ${member.email}` : ""}
            {member.status === "DISABLED" ? " · turned off" : ""}
            {member.password_set ? "" : " · password not set yet"}
            {member.role !== "OWNER" && member.status !== "DISABLED" ? (
              <span>
                {" "}
                <button className="btn" type="button" onClick={() => { void post({ action: "role", user_sub: member.user_sub, role: member.role === "CLERK" ? "CO_OWNER_MANAGER" : "CLERK" }).catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not change that role.")); }}>
                  {member.role === "CLERK" ? "Make manager" : "Make clerk"}
                </button>
                <button className="btn" type="button" onClick={() => { void post({ action: "deactivate", user_sub: member.user_sub }).catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not turn off that account.")); }}>
                  Turn off access
                </button>
              </span>
            ) : null}
          </li>
        ))}
      </ul>
      <label className="field span staff-password-field">Set your password
        <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" />
      </label>
      <button className="btn" type="button" onClick={() => {
        void csrfFetch("/api/auth/set-password", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ password }),
        }).then(async (response) => {
          const data = await response.json().catch(() => ({})) as { error?: string };
          if (!response.ok) throw new Error(data.error || "Could not save that password.");
          setNotice("Password saved. Use it the next time you sign in.");
          setPassword("");
          await load();
        }).catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not save that password."));
      }}>Save password</button>
    </section>
  );
}
