// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { useMemo, useState } from "react";

const CREDIT: Record<string, Record<string, number>> = {
  Hardcover: { "Like new": 8, Good: 5, Fair: 3 },
  Paperback: { "Like new": 4, Good: 3, Fair: 2 },
};

export function DemoTradeIn() {
  const [format, setFormat] = useState("Paperback");
  const [condition, setCondition] = useState("Good");
  const credit = useMemo(() => CREDIT[format]?.[condition] ?? 0, [format, condition]);

  return (
    <section className="demo-panel" aria-labelledby="demo-trade-heading">
      <p className="eyebrow">Demo preview</p>
      <h2 id="demo-trade-heading">Used-book trade-in credit estimator</h2>
      <p>This is a demo estimate only. It does not create store credit or send a request.</p>
      <div className="demo-trade-fields">
        <label className="field">Format
          <select value={format} onChange={(event) => setFormat(event.target.value)}>
            <option>Paperback</option>
            <option>Hardcover</option>
          </select>
        </label>
        <label className="field">Condition
          <select value={condition} onChange={(event) => setCondition(event.target.value)}>
            <option>Like new</option>
            <option>Good</option>
            <option>Fair</option>
          </select>
        </label>
      </div>
      <p className="demo-credit" role="status">Estimated store credit: ${credit}</p>
    </section>
  );
}
