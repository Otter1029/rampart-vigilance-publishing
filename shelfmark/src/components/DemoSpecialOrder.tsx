// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { useState } from "react";

export function DemoSpecialOrder() {
  const [title, setTitle] = useState("The Wind in the Willows");
  const [note, setNote] = useState("Please hold a gift copy for Saturday.");

  return (
    <section className="demo-panel" aria-labelledby="demo-order-heading">
      <p className="eyebrow">Demo preview</p>
      <h2 id="demo-order-heading">Special-order request card</h2>
      <p>This card shows how a reader request can look. Nothing is sent from this demo.</p>
      <label className="field">Requested title
        <input value={title} onChange={(event) => setTitle(event.target.value)} />
      </label>
      <label className="field">Note for the shop
        <textarea value={note} onChange={(event) => setNote(event.target.value)} rows={3} />
      </label>
      <p className="demo-order-preview" role="status">Preview: {title || "Untitled request"}{note ? ` — ${note}` : ""}</p>
    </section>
  );
}
