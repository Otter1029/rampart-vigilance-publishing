// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { useState } from "react";
import { TENANT_ONE_SHELF_CODES } from "@/lib/shelf-codes";

const STEPS = [
  "Store profile",
  "Sales tax",
  "Shelf and bin codes",
  "Trade-in rules",
  "Square sync",
  "Sample data",
  "Storefront chat and loyalty",
  "First Shift checklist",
];

export function GuidedStoreSetup({
  storeName,
  address,
  samples,
  onSkip,
  onDone,
  onToggleSamples,
}: {
  storeName: string;
  address: string;
  samples: number;
  onSkip: () => void;
  onDone: () => void;
  onToggleSamples: (enabled: boolean) => void;
}) {
  const [step, setStep] = useState(0);
  const [taxRate, setTaxRate] = useState("");
  return (
    <section className="card">
      <h2>Guided Store Setup</h2>
      <p className="muted">Step {step + 1} of 8 · {STEPS[step]}. Each step can use the store defaults.</p>
      {step === 0 ? <p>{storeName}<br />{address}<br />The Printed Page public desk: 610 Highway 39, Unit B, Ingram, TX 78025</p> : null}
      {step === 1 ? (
        <label className="field">Sales tax rate
          <input value={taxRate} onChange={(event) => setTaxRate(event.target.value)} placeholder="Confirm your local rate" />
        </label>
      ) : null}
      {step === 2 ? <p>{TENANT_ONE_SHELF_CODES.slice(0, 8).join(", ")} and the hold bins are ready to edit on the floor.</p> : null}
      {step === 3 ? <p>CypressBound Indie Standard: store credit is the default, cash stays owner-approved, duplicate cap 2, assumed list price $15.00, online net floor $8.00.</p> : null}
      {step === 4 ? <p>Square sync starts on CSV first. Sandbox API preview is optional and needs no live credentials.</p> : null}
      {step === 5 ? (
        <div className="toolbar">
          <button className="btn" type="button" onClick={() => onToggleSamples(true)}>Load sample data</button>
          <button className="btn" type="button" onClick={() => onToggleSamples(false)}>Clear sample data</button>
          <span className="muted">{samples} sample rows on this store.</span>
        </div>
      ) : null}
      {step === 6 ? <p>The storefront widget key and the four loyalty tiers are already seeded for this store. Copy the embed tag from Storefront chat.</p> : null}
      {step === 7 ? <p>The First Shift Checklist is ready on the floor. Scan one bay, quote one trade-in, preview Square, and open the inbox.</p> : null}
      <div className="toolbar">
        <button className="btn" type="button" onClick={onSkip}>Use defaults</button>
        {step < 7 ? <button className="btn primary" type="button" onClick={() => setStep(step + 1)}>Next</button> : <button className="btn primary" type="button" onClick={onDone}>Finish setup</button>}
      </div>
    </section>
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
