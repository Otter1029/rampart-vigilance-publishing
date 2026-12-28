// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { useEffect, useState } from "react";
import { csrfFetch } from "@/lib/csrf-fetch";
import { showTurnOffAccess, staffDisplayName } from "@/lib/staff-display";
import { EmployeeRecordsPanel } from "./EmployeeRecordsPanel";

type Member = {
  membership_id: string;
  user_sub: string;
  display_name: string;
  role: string;
  email: string | null;
  status: string;
  password_set: boolean;
  signed_in: boolean;
  can_issue_link: boolean;
  job_title: string | null;
  photo_url: string | null;
};

const ROLE_LABEL: Record<string, string> = {
  OWNER: "Owner",
  CO_OWNER_MANAGER: "Manager",
  CLERK: "Clerk",
};

const NO_MAIL_COPY = "Email isn't set up yet. Copy this link and give it to them in person or by text.";

function handoffLabel(member: Member): string {
  return member.status === "PENDING" || !member.password_set ? "Copy invite link" : "Copy password reset link";
}

function canShowHandoff(member: Member, emailDelivery: boolean): boolean {
  if (emailDelivery || member.status === "DISABLED" || member.signed_in) return false;
  return member.can_issue_link;
}

export function StaffManagementCard({ storeQuery, role, onError }: { storeQuery: string; role: string; onError: (value: string) => void }) {
  const manager = role === "OWNER" || role === "CO_OWNER_MANAGER";
  const [members, setMembers] = useState<Member[]>([]);
  const [emailDelivery, setEmailDelivery] = useState(true);
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [inviteRole, setInviteRole] = useState("CLERK");
  const [notice, setNotice] = useState("");
  const [handoff, setHandoff] = useState("");
  const [handoffKind, setHandoffKind] = useState<"invite" | "reset">("invite");
  const [password, setPassword] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [recordsFor, setRecordsFor] = useState("");
  const [titleDraft, setTitleDraft] = useState<Record<string, string>>({});
  const [recoveryConfigured, setRecoveryConfigured] = useState(false);
  const [recoveryChoices, setRecoveryChoices] = useState<Array<{ key: string; label: string }>>([]);
  const [recoveryKeys, setRecoveryKeys] = useState(["", "", ""]);
  const [recoveryAnswers, setRecoveryAnswers] = useState(["", "", ""]);
  const [recoveryPassword, setRecoveryPassword] = useState("");
  const [recoveryNotice, setRecoveryNotice] = useState("");
  const [recoveryError, setRecoveryError] = useState("");

  const signedIn = members.find((member) => member.signed_in);
  const passwordAlreadySet = Boolean(signedIn?.password_set);

  async function load() {
    const response = await csrfFetch(`/api/staff?${storeQuery}`);
    const data = await response.json().catch(() => ({})) as { members?: Member[]; emailDelivery?: boolean; error?: string };
    if (!response.ok) throw new Error(data.error || "Could not load staff.");
    setMembers(data.members ?? []);
    setEmailDelivery(data.emailDelivery !== false);
  }

  useEffect(() => {
    let cancelled = false;
    csrfFetch("/api/auth/recovery-questions")
      .then(async (response) => {
        const data = await response.json().catch(() => ({})) as {
          configured?: boolean;
          choices?: Array<{ key: string; label: string }>;
          questions?: Array<{ key: string; label: string }>;
        };
        if (!response.ok || cancelled) return;
        setRecoveryConfigured(Boolean(data.configured));
        setRecoveryChoices(data.choices ?? []);
        const keys = (data.questions ?? []).map((question) => question.key);
        setRecoveryKeys([keys[0] ?? "", keys[1] ?? "", keys[2] ?? ""]);
      })
      .catch(() => undefined);
    csrfFetch(`/api/staff?${storeQuery}`)
      .then(async (response) => {
        const data = await response.json().catch(() => ({})) as { members?: Member[]; emailDelivery?: boolean; error?: string };
        if (!response.ok) throw new Error(data.error || "Could not load staff.");
        if (!cancelled) {
          setMembers(data.members ?? []);
          setEmailDelivery(data.emailDelivery !== false);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) onError(err instanceof Error ? err.message : "Could not load staff.");
      });
    return () => {
      cancelled = true;
    };
  }, [storeQuery, onError]);

  async function post(body: Record<string, unknown>, kind: "invite" | "reset" = "invite") {
    const response = await csrfFetch(`/api/staff?${storeQuery}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await response.json().catch(() => ({})) as { error?: string; message?: string; path?: string };
    if (!response.ok) throw new Error(data.error || "Could not update staff.");
    setHandoffKind(kind);
    setHandoff(data.path || "");
    setNotice(data.message || "Staff list updated.");
    await load();
  }

  async function copyHandoff() {
    if (!handoff) return;
    const url = handoff.startsWith("http") ? handoff : `${window.location.origin}${handoff}`;
    try {
      await navigator.clipboard.writeText(url);
      setNotice("Link copied. It works once.");
    } catch {
      setNotice("Copy the link below. It works once.");
    }
    setHandoff("");
  }

  return (
    <section className="card staff-management-card">
      <h2>Staff sign-in</h2>
      <p className="muted">{manager ? "Add a manager or clerk by email. They set a password from the link. Clerks cannot change this list." : "People who work at this store. Employee records stay with the owner and managers."}</p>
      {manager && !emailDelivery ? <p className="muted">{NO_MAIL_COPY}</p> : null}
      {manager ? (
        <>
          <div className="fields">
            <label className="field">Name<input value={displayName} onChange={(event) => setDisplayName(event.target.value)} /></label>
            <label className="field">Email<input value={email} onChange={(event) => setEmail(event.target.value)} /></label>
            <label className="field">Role
              <select value={inviteRole} onChange={(event) => setInviteRole(event.target.value)}>
                <option value="CLERK">Clerk</option>
                {role === "OWNER" ? <option value="CO_OWNER_MANAGER">Manager</option> : null}
              </select>
            </label>
          </div>
          <button className="btn copper" type="button" onClick={() => { void post({ action: "invite", email, display_name: displayName, role: inviteRole }, "invite").catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not invite that person.")); }}>
            Send invite
          </button>
        </>
      ) : null}
      {notice ? <p className="banner match" role="status">{notice}</p> : null}
      {handoff ? (
        <div className="banner match" role="status">
          <p>{NO_MAIL_COPY}</p>
          <label className="field span">One-time link
            <input readOnly value={handoff.startsWith("http") ? handoff : `${typeof window === "undefined" ? "" : window.location.origin}${handoff}`} />
          </label>
          <button className="btn" type="button" onClick={() => { void copyHandoff(); }}>
            {handoffKind === "reset" ? "Copy password reset link" : "Copy invite link"}
          </button>
        </div>
      ) : null}
      <ul>
        {members.map((member) => (
          <li key={member.user_sub} className="staff-row">
            {member.photo_url ? (
              // Staff photos are served only to signed-in people at this store.
              // eslint-disable-next-line @next/next/no-img-element
              <img className="staff-avatar" src={member.photo_url} alt="" referrerPolicy="no-referrer" />
            ) : <span className="staff-avatar staff-avatar-empty" aria-hidden="true">{(member.display_name || "?").slice(0, 1)}</span>}
            <strong>{staffDisplayName(member.display_name, member.email)}</strong> · {ROLE_LABEL[member.role] || member.role}
            {member.job_title ? ` · ${member.job_title}` : ""}
            {member.email ? ` · ${member.email}` : ""}
            {member.status === "DISABLED" ? " · turned off" : ""}
            {member.status === "PENDING" ? " · invite pending" : ""}
            {member.password_set ? "" : " · password not set yet"}
            {manager && member.role !== "OWNER" && member.status === "ACTIVE" ? (
              <span>
                {" "}
                <button className="btn" type="button" onClick={() => { void post({ action: "role", user_sub: member.user_sub, role: member.role === "CLERK" ? "CO_OWNER_MANAGER" : "CLERK" }).catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not change that role.")); }}>
                  {member.role === "CLERK" ? "Make manager" : "Make clerk"}
                </button>
              </span>
            ) : null}
            {manager && canShowHandoff(member, emailDelivery) ? (
              <span>
                {" "}
                <button className="btn" type="button" onClick={() => { void post({ action: "handoff", user_sub: member.user_sub }, member.status === "PENDING" || !member.password_set ? "invite" : "reset").catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not make that link.")); }}>
                  {handoffLabel(member)}
                </button>
              </span>
            ) : null}
            {manager && showTurnOffAccess(member) ? (
              <span>
                {" "}
                <button className="btn" type="button" onClick={() => { void post({ action: "deactivate", user_sub: member.user_sub }).catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not turn off that account.")); }}>
                  Turn off access
                </button>
              </span>
            ) : null}
            {manager && member.status === "DISABLED" && member.role !== "OWNER" ? (
              <span>
                {" "}
                <button className="btn" type="button" onClick={() => { void post({ action: "reactivate", user_sub: member.user_sub }).catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not turn access back on.")); }}>
                  Turn access back on
                </button>
              </span>
            ) : null}
            {manager ? (
              <div className="staff-record-actions">
                <label className="field">Job title
                  <input
                    value={titleDraft[member.membership_id] ?? member.job_title ?? ""}
                    onChange={(event) => setTitleDraft({ ...titleDraft, [member.membership_id]: event.target.value })}
                  />
                </label>
                <label className="btn upload-btn">
                  {member.photo_url ? "Replace photo" : "Add photo"}
                  <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (!file) return;
                    const body = new FormData();
                    body.set("membership_id", member.membership_id);
                    body.set("job_title", titleDraft[member.membership_id] ?? member.job_title ?? "");
                    body.set("photo", file);
                    void csrfFetch(`/api/v1/staff/employee-photos?${storeQuery}`, { method: "POST", body })
                      .then(async (response) => {
                        const data = await response.json().catch(() => ({})) as { error?: string };
                        if (!response.ok) throw new Error(data.error || "Could not save that photo.");
                        setNotice("Photo saved.");
                        await load();
                      })
                      .catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not save that photo."));
                  }} />
                </label>
                <button className="btn" type="button" onClick={() => {
                  const body = new FormData();
                  body.set("membership_id", member.membership_id);
                  body.set("job_title", titleDraft[member.membership_id] ?? member.job_title ?? "");
                  void csrfFetch(`/api/v1/staff/employee-photos?${storeQuery}`, { method: "POST", body })
                    .then(async (response) => {
                      const data = await response.json().catch(() => ({})) as { error?: string };
                      if (!response.ok) throw new Error(data.error || "Could not save that title.");
                      setNotice("Title saved.");
                      await load();
                    })
                    .catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not save that title."));
                }}>Save title</button>
                <button className="btn" type="button" onClick={() => setRecordsFor(member.membership_id)}>Employee records</button>
              </div>
            ) : null}
            {manager && recordsFor === member.membership_id ? (
              <EmployeeRecordsPanel
                storeQuery={storeQuery}
                membershipId={member.membership_id}
                personName={member.display_name}
                onClose={() => setRecordsFor("")}
                onError={onError}
              />
            ) : null}
          </li>
        ))}
      </ul>
      {passwordAlreadySet ? (
        <label className="field span staff-password-field">Current password
          <input type="password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} autoComplete="current-password" />
        </label>
      ) : null}
      <label className="field span staff-password-field">{passwordAlreadySet ? "New password" : "Set your password"}
        <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" />
      </label>
      <button className="btn" type="button" onClick={() => {
        void csrfFetch("/api/auth/set-password", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ password, current_password: currentPassword }),
        }).then(async (response) => {
          const data = await response.json().catch(() => ({})) as { error?: string };
          if (!response.ok) throw new Error(data.error || "Could not save that password.");
          setNotice("Password saved. Use it the next time you sign in.");
          setPassword("");
          setCurrentPassword("");
          await load();
        }).catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not save that password."));
      }}>Save password</button>
      <h3>Recovery questions</h3>
      <p className="muted">Save two or three questions so you can reset your password if email is unavailable. Answers are stored hashed and are never shown again.</p>
      {[0, 1, 2].map((index) => (
        <div className="fields" key={index}>
          <label className="field span">{index === 2 ? "Third question (optional)" : `Question ${index + 1}`}
            <select value={recoveryKeys[index] ?? ""} onChange={(event) => setRecoveryKeys((current) => current.map((key, keyIndex) => keyIndex === index ? event.target.value : key))}>
              <option value="">Choose a question</option>
              {recoveryChoices.map((choice) => (
                <option key={choice.key} value={choice.key}>{choice.label}</option>
              ))}
            </select>
          </label>
          <label className="field span">Answer
            <input value={recoveryAnswers[index] ?? ""} onChange={(event) => setRecoveryAnswers((current) => current.map((answer, answerIndex) => answerIndex === index ? event.target.value : answer))} autoComplete="off" />
          </label>
        </div>
      ))}
      {recoveryConfigured ? (
        <label className="field span staff-password-field">Current password
          <input type="password" value={recoveryPassword} onChange={(event) => setRecoveryPassword(event.target.value)} autoComplete="current-password" />
        </label>
      ) : null}
      {recoveryError ? <p className="field-error">{recoveryError}</p> : null}
      {recoveryNotice ? <p className="banner match" role="status">{recoveryNotice}</p> : null}
      <button className="btn" type="button" onClick={() => {
        const questions = recoveryKeys
          .map((key, index) => ({ key, answer: recoveryAnswers[index] ?? "" }))
          .filter((item) => item.key);
        setRecoveryError("");
        setRecoveryNotice("");
        void csrfFetch("/api/auth/recovery-questions", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "save", questions, current_password: recoveryPassword }),
        }).then(async (response) => {
          const data = await response.json().catch(() => ({})) as { error?: string };
          if (!response.ok) throw new Error(data.error || "Could not save those recovery questions.");
          setRecoveryNotice("Recovery questions saved.");
          setRecoveryConfigured(true);
          setRecoveryAnswers(["", "", ""]);
          setRecoveryPassword("");
        }).catch((err: unknown) => setRecoveryError(err instanceof Error ? err.message : "Could not save those recovery questions."));
      }}>Save recovery questions</button>
    </section>
  );
}
