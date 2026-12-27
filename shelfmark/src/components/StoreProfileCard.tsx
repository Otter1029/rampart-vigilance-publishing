// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { csrfFetch } from "@/lib/csrf-fetch";
import { DAY_KEYS, DAY_LABELS, defaultWeekHours, type WeekHours } from "@/lib/store-setup";
import { useEffect, useState } from "react";

type Profile = {
  slug: string;
  tagline: string;
  about: string;
  street: string;
  unit: string;
  city: string;
  region: string;
  postal: string;
  phone: string;
  email: string;
  week: WeekHours | null;
  website: string;
  instagram: string;
  facebook: string;
  x: string;
  tiktok: string;
  logoUrl: string | null;
  aboutPath: string;
};

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = init?.body instanceof FormData ? (init.headers ?? {}) : { "content-type": "application/json", ...(init?.headers ?? {}) };
  const response = await csrfFetch(path, { ...init, headers });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(data.error || "Could not save the store profile.");
  return data;
}

export function StoreProfileCard({
  storeQuery,
  role,
  onChanged,
  onError,
}: {
  storeQuery: string;
  role: string;
  onChanged: () => void;
  onError: (value: string) => void;
}) {
  const canWrite = role === "OWNER" || role === "CO_OWNER_MANAGER";
  const [form, setForm] = useState<Profile | null>(null);
  const [notice, setNotice] = useState("");

  const reload = () => {
    api<{ profile: Profile }>(`/api/v1/staff/store-profile?${storeQuery}`)
      .then((data) => setForm({ ...data.profile, week: data.profile.week ?? defaultWeekHours() }))
      .catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not load the store profile."));
  };

  useEffect(() => { reload(); }, [storeQuery]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!form) return <section className="card"><h2>Store profile</h2><p className="muted">Loading the public store page…</p></section>;

  const week = form.week ?? defaultWeekHours();

  return (
    <section className="card store-profile-card">
      <h2>Store profile</h2>
      <p className="muted">These details appear on the public store page. Staff notes and employee records stay private.</p>
      <p><a href={form.aboutPath}>View the public about page</a></p>
      {form.logoUrl ? (
        // Logo bytes are served with a locked-down content policy.
        // eslint-disable-next-line @next/next/no-img-element
        <img className="store-logo" src={form.logoUrl} alt="" referrerPolicy="no-referrer" />
      ) : <p className="muted">No store logo yet. PNG, JPEG, or WebP up to 2 MB.</p>}
      {canWrite ? (
        <div className="toolbar">
          <label className="btn upload-btn">
            {form.logoUrl ? "Replace logo" : "Upload logo"}
            <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => {
              const file = event.target.files?.[0];
              if (!file) return;
              const body = new FormData();
              body.set("logo", file);
              api(`/api/v1/staff/branding/logo?${storeQuery}`, { method: "POST", body })
                .then(() => { setNotice("Logo saved."); reload(); onChanged(); })
                .catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not save that logo."));
            }} />
          </label>
          {form.logoUrl ? (
            <button className="btn" type="button" onClick={() => {
              api(`/api/v1/staff/branding/logo?${storeQuery}`, { method: "DELETE" })
                .then(() => { setNotice("Logo removed."); reload(); onChanged(); })
                .catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not remove the logo."));
            }}>Remove logo</button>
          ) : null}
        </div>
      ) : null}
      <div className="fields">
        <label className="field span">Tagline<input value={form.tagline} disabled={!canWrite} onChange={(event) => setForm({ ...form, tagline: event.target.value })} /></label>
        <label className="field span">Store story<textarea value={form.about} disabled={!canWrite} rows={5} onChange={(event) => setForm({ ...form, about: event.target.value })} /></label>
        <label className="field span">Street address<input value={form.street} disabled={!canWrite} onChange={(event) => setForm({ ...form, street: event.target.value })} /></label>
        <label className="field">Unit or suite<input value={form.unit} disabled={!canWrite} onChange={(event) => setForm({ ...form, unit: event.target.value })} /></label>
        <label className="field">City<input value={form.city} disabled={!canWrite} onChange={(event) => setForm({ ...form, city: event.target.value })} /></label>
        <label className="field">State<input value={form.region} disabled={!canWrite} onChange={(event) => setForm({ ...form, region: event.target.value })} /></label>
        <label className="field">ZIP<input value={form.postal} disabled={!canWrite} onChange={(event) => setForm({ ...form, postal: event.target.value })} /></label>
        <label className="field">Public phone<input value={form.phone} disabled={!canWrite} onChange={(event) => setForm({ ...form, phone: event.target.value })} /></label>
        <label className="field">Public email<input value={form.email} disabled={!canWrite} onChange={(event) => setForm({ ...form, email: event.target.value })} /></label>
        <label className="field">Website<input value={form.website} disabled={!canWrite} placeholder="https://" onChange={(event) => setForm({ ...form, website: event.target.value })} /></label>
        <label className="field">Instagram<input value={form.instagram} disabled={!canWrite} placeholder="https://" onChange={(event) => setForm({ ...form, instagram: event.target.value })} /></label>
        <label className="field">Facebook<input value={form.facebook} disabled={!canWrite} placeholder="https://" onChange={(event) => setForm({ ...form, facebook: event.target.value })} /></label>
        <label className="field">X<input value={form.x} disabled={!canWrite} placeholder="https://" onChange={(event) => setForm({ ...form, x: event.target.value })} /></label>
        <label className="field">TikTok<input value={form.tiktok} disabled={!canWrite} placeholder="https://" onChange={(event) => setForm({ ...form, tiktok: event.target.value })} /></label>
      </div>
      <h3>Weekly hours</h3>
      <div className="hours-stack">
        {DAY_KEYS.map((day) => (
          <div className="hours-row" key={day}>
            <label className="setup-check">
              <input
                type="checkbox"
                checked={week[day].open}
                disabled={!canWrite}
                onChange={(event) => setForm({ ...form, week: { ...week, [day]: { ...week[day], open: event.target.checked } } })}
              />
              {DAY_LABELS[day]}
            </label>
            <label className="field">Opens<input type="time" value={week[day].start} disabled={!canWrite || !week[day].open} onChange={(event) => setForm({ ...form, week: { ...week, [day]: { ...week[day], start: event.target.value } } })} /></label>
            <label className="field">Closes<input type="time" value={week[day].end} disabled={!canWrite || !week[day].open} onChange={(event) => setForm({ ...form, week: { ...week, [day]: { ...week[day], end: event.target.value } } })} /></label>
          </div>
        ))}
      </div>
      {canWrite ? (
        <button className="btn primary" type="button" onClick={() => {
          api(`/api/v1/staff/store-profile?${storeQuery}`, {
            method: "PUT",
            body: JSON.stringify({
              tagline: form.tagline,
              about: form.about,
              street: form.street,
              unit: form.unit,
              city: form.city,
              region: form.region,
              postal: form.postal,
              phone: form.phone,
              email: form.email,
              week,
              website: form.website,
              instagram: form.instagram,
              facebook: form.facebook,
              x: form.x,
              tiktok: form.tiktok,
            }),
          }).then(() => { setNotice("Store profile saved."); reload(); onChanged(); })
            .catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not save the store profile."));
        }}>Save store profile</button>
      ) : <p className="muted">Clerks can view the store profile. Owners and managers can change it.</p>}
      {notice ? <p className="banner match" role="status">{notice}</p> : null}
    </section>
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
