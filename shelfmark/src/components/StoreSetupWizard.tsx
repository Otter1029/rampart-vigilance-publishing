// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { useEffect, useState } from "react";
import { CypressBoundLogo } from "@/components/CypressBoundLogo";
import { csrfFetch } from "@/lib/csrf-fetch";
import { storeWebAddressFromName } from "@/lib/store-web-address";
import {
  DAY_KEYS,
  DAY_LABELS,
  SETUP_STEPS,
  STORE_LOOKS,
  TIME_ZONES,
  defaultWeekHours,
  type WeekHours,
} from "@/lib/store-setup";
import { StaffManagementCard } from "@/components/StaffManagementCard";
import { SquareSyncWizard } from "@/components/m3/SquareSyncWizard";
import { CatalogImportExportCard } from "@/components/m7/CatalogImportExportCard";
import { FirstShiftChecklistCard, type ChecklistState } from "@/components/m3/onboarding/FirstShiftChecklistCard";

type SetupState = {
  storeId: string;
  storeSlug: string;
  currentStep: number;
  details: {
    displayName: string;
    slug: string;
    street: string;
    unit: string;
    city: string;
    region: string;
    postal: string;
    phone: string;
    email: string;
    look: string;
  };
  hours: { timezone: string; week: WeekHours; taxRate: string };
};

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await csrfFetch(path, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
  });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(data.error || "Could not save setup.");
  return data;
}

export function StoreSetupWizard() {
  const [state, setState] = useState<SetupState | null>(null);
  const [step, setStep] = useState(2);
  const [error, setError] = useState("");
  const [sheetOpen, setSheetOpen] = useState(false);
  const [slugEdited, setSlugEdited] = useState(false);
  const [lookOpen, setLookOpen] = useState(false);
  const [checklist, setChecklist] = useState<ChecklistState>({});

  useEffect(() => {
    api<SetupState>("/api/setup")
      .then((data) => {
        setState(data);
        setStep(Math.max(2, data.currentStep || 2));
        setSlugEdited(Boolean(data.details.slug));
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Could not load store setup."));
  }, []);

  if (error && !state) return <main className="shell"><div className="banner">{error}</div></main>;
  if (!state) return <main className="shell"><p className="muted">Loading store setup…</p></main>;

  const stepName = SETUP_STEPS.find((item) => item.n === step)?.name ?? "Store details";
  const storeQuery = `store=${encodeURIComponent(state.storeSlug)}`;

  async function saveLater() {
    await api("/api/setup", { method: "POST", body: JSON.stringify({ action: "finish-later", step }) });
    window.location.assign("/");
  }

  async function advance(from: number) {
    const result = await api<{ finished?: boolean; nextStep?: number }>("/api/setup", {
      method: "POST",
      body: JSON.stringify({ action: "advance", step: from }),
    });
    if (result.finished) {
      window.location.assign("/");
      return;
    }
    setStep(result.nextStep ?? from + 1);
  }

  return (
    <div className="setup-shell">
      <header className="topbar">
        <div className="brand">
          <CypressBoundLogo variant="light" showWordmark />
          <span>Independent bookstore operations</span>
        </div>
      </header>
      <div className="setup-mobile-bar">
        <strong>Step {step} of 7 · {stepName}</strong>
        <button className="btn" type="button" onClick={() => setSheetOpen(true)}>See all steps</button>
      </div>
      {sheetOpen ? (
        <>
          <button className="setup-sheet-scrim" type="button" aria-label="Close setup steps" onClick={() => setSheetOpen(false)} />
          <div className="setup-sheet" role="dialog" aria-label="All setup steps">
            <ol>
              {SETUP_STEPS.map((item) => (
                <li key={item.n} className={item.n === step ? "active" : ""}>
                  <button className="btn" type="button" onClick={() => { setStep(item.n); setSheetOpen(false); }}>
                    {item.n} {item.name}
                  </button>
                </li>
              ))}
            </ol>
            <button className="btn setup-sheet-close" type="button" onClick={() => setSheetOpen(false)}>Close</button>
          </div>
        </>
      ) : null}
      <div className="setup-layout">
        <nav className="setup-rail" aria-label="Setup steps">
          <ol>
            {SETUP_STEPS.map((item) => (
              <li key={item.n} className={item.n === step ? "active" : item.n < step ? "done" : ""}>
                <button className="btn" type="button" onClick={() => setStep(item.n)}>{item.n} {item.name}</button>
              </li>
            ))}
          </ol>
        </nav>
        <main className="setup-main">
          <section className="card setup-card">
            <p className="eyebrow">Step {step} of 7</p>
            <h1>{stepName}</h1>
            {error ? <p className="field-error">{error}</p> : null}

            {step === 1 ? <p>Your owner account is ready. Continue with the store details.</p> : null}

            {step === 2 ? (
              <div className="fields">
                <label className="field span">Store name
                  <input value={state.details.displayName} onChange={(event) => {
                    const displayName = event.target.value;
                    setState({
                      ...state,
                      details: {
                        ...state.details,
                        displayName,
                        slug: slugEdited ? state.details.slug : storeWebAddressFromName(displayName),
                      },
                    });
                  }} />
                </label>
                <label className="field span">Street address
                  <input value={state.details.street} onChange={(event) => setState({ ...state, details: { ...state.details, street: event.target.value } })} />
                </label>
                <label className="field span">Unit or suite (optional)
                  <input value={state.details.unit} onChange={(event) => setState({ ...state, details: { ...state.details, unit: event.target.value } })} />
                </label>
                <label className="field">City
                  <input value={state.details.city} onChange={(event) => setState({ ...state, details: { ...state.details, city: event.target.value } })} />
                </label>
                <label className="field">State
                  <input value={state.details.region} onChange={(event) => setState({ ...state, details: { ...state.details, region: event.target.value } })} />
                </label>
                <label className="field">ZIP
                  <input value={state.details.postal} onChange={(event) => setState({ ...state, details: { ...state.details, postal: event.target.value } })} />
                </label>
                <label className="field">Phone (optional)
                  <input value={state.details.phone} onChange={(event) => setState({ ...state, details: { ...state.details, phone: event.target.value } })} />
                </label>
                <label className="field">Email (optional)
                  <input value={state.details.email} onChange={(event) => setState({ ...state, details: { ...state.details, email: event.target.value } })} />
                </label>
                <label className="field span">Store web address
                  <input value={state.details.slug} onChange={(event) => { setSlugEdited(true); setState({ ...state, details: { ...state.details, slug: event.target.value } }); }} />
                </label>
                <p className="muted">cypressbound.com/s/{state.details.slug || "your-store"}</p>
                <button className="btn" type="button" onClick={() => setLookOpen((value) => !value)}>Store look (optional)</button>
                {lookOpen ? (
                  <div className="look-swatches">
                    {STORE_LOOKS.map((look) => (
                      <button
                        key={look.id}
                        className={`look-swatch${state.details.look === look.id ? " active" : ""}`}
                        type="button"
                        onClick={() => setState({ ...state, details: { ...state.details, look: look.id } })}
                      >
                        <span style={{ background: look.primary }} />
                        <span style={{ background: look.accent }} />
                        {look.label}
                      </button>
                    ))}
                  </div>
                ) : null}
                <div className="setup-save-row">
                  <button className="btn primary setup-primary" type="button" onClick={() => {
                    setError("");
                    api<{ nextStep: number }>("/api/setup", { method: "POST", body: JSON.stringify({ action: "details", ...state.details }) })
                      .then((result) => setStep(result.nextStep))
                      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Could not save store details."));
                  }}>Save store details</button>
                  <button className="btn setup-later" type="button" onClick={() => { void saveLater().catch((err: unknown) => setError(err instanceof Error ? err.message : "Could not save.")); }}>
                    Save & finish later
                  </button>
                </div>
              </div>
            ) : null}

            {step === 3 ? (
              <div className="fields">
                <label className="field span">Time zone
                  <select value={state.hours.timezone} onChange={(event) => setState({ ...state, hours: { ...state.hours, timezone: event.target.value } })}>
                    {TIME_ZONES.map((zone) => <option key={zone.id} value={zone.id}>{zone.label}</option>)}
                  </select>
                </label>
                <div className="gate-actions">
                  <button className="btn" type="button" onClick={() => {
                    const monday = state.hours.week.mon;
                    setState({
                      ...state,
                      hours: {
                        ...state.hours,
                        week: { ...state.hours.week, tue: { ...monday }, wed: { ...monday }, thu: { ...monday }, fri: { ...monday } },
                      },
                    });
                  }}>Copy Monday to weekdays</button>
                  <button className="btn" type="button" onClick={() => {
                    const monday = state.hours.week.mon;
                    const week = defaultWeekHours();
                    for (const day of DAY_KEYS) week[day] = { ...monday };
                    setState({ ...state, hours: { ...state.hours, week } });
                  }}>Same hours every day</button>
                </div>
                {DAY_KEYS.map((day) => (
                  <div key={day} className="hours-row">
                    <label className="setup-check">
                      <input
                        type="checkbox"
                        checked={state.hours.week[day].open}
                        onChange={(event) => setState({
                          ...state,
                          hours: { ...state.hours, week: { ...state.hours.week, [day]: { ...state.hours.week[day], open: event.target.checked } } },
                        })}
                      />
                      {DAY_LABELS[day]} open
                    </label>
                    <label className="field">Opens
                      <input type="time" value={state.hours.week[day].start} onChange={(event) => setState({
                        ...state,
                        hours: { ...state.hours, week: { ...state.hours.week, [day]: { ...state.hours.week[day], start: event.target.value } } },
                      })} />
                    </label>
                    <label className="field">Closes
                      <input type="time" value={state.hours.week[day].end} onChange={(event) => setState({
                        ...state,
                        hours: { ...state.hours, week: { ...state.hours.week, [day]: { ...state.hours.week[day], end: event.target.value } } },
                      })} />
                    </label>
                  </div>
                ))}
                <label className="field span">Sales tax rate (%)
                  <input value={state.hours.taxRate} onChange={(event) => setState({ ...state, hours: { ...state.hours, taxRate: event.target.value } })} />
                </label>
                <button className="btn primary setup-primary" type="button" onClick={() => {
                  setError("");
                  api<{ nextStep: number }>("/api/setup", { method: "POST", body: JSON.stringify({ action: "hours", ...state.hours }) })
                    .then((result) => setStep(result.nextStep))
                    .catch((err: unknown) => setError(err instanceof Error ? err.message : "Could not save hours."));
                }}>Save hours and sales tax</button>
              </div>
            ) : null}

            {step === 4 ? (
              <>
                <StaffManagementCard storeQuery={storeQuery} role="OWNER" onError={setError} />
                <div className="gate-actions">
                  <button className="btn primary setup-primary" type="button" onClick={() => { void advance(4); }}>Continue</button>
                  <button className="btn" type="button" onClick={() => { void advance(4); }}>Skip for now</button>
                </div>
              </>
            ) : null}

            {step === 5 ? (
              <>
                <SquareSyncWizard storeId={state.storeId} onError={setError} />
                <div className="gate-actions">
                  <button className="btn primary setup-primary" type="button" onClick={() => { void advance(5); }}>Continue</button>
                  <button className="btn" type="button" onClick={() => { void advance(5); }}>Skip for now</button>
                </div>
              </>
            ) : null}

            {step === 6 ? (
              <>
                <CatalogImportExportCard storeQuery={storeQuery} onError={setError} onChanged={() => undefined} />
                <div className="gate-actions">
                  <button className="btn primary setup-primary" type="button" onClick={() => { void advance(6); }}>Continue</button>
                  <button className="btn" type="button" onClick={() => { void advance(6); }}>Skip for now</button>
                </div>
              </>
            ) : null}

            {step === 7 ? (
              <>
                <FirstShiftChecklistCard checklist={checklist} onHide={() => setChecklist({})} onOpenSheet={() => undefined} />
                <div className="gate-actions">
                  <button className="btn primary setup-primary" type="button" onClick={() => { void advance(7); }}>Finish setup</button>
                  <button className="btn" type="button" onClick={() => { void advance(7); }}>Skip for now</button>
                </div>
              </>
            ) : null}

            {step === 2 ? null : (
              <button className="btn setup-later" type="button" onClick={() => { void saveLater().catch((err: unknown) => setError(err instanceof Error ? err.message : "Could not save.")); }}>
                Save & finish later
              </button>
            )}
          </section>
        </main>
      </div>
    </div>
  );
}
