// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { useState } from "react";
import { csrfFetch } from "@/lib/csrf-fetch";

export function StoreClosureForm() {
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function requestClosure() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await csrfFetch("/api/v1/account/store-closure", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ confirm: true }),
      });
      const data = await response.json().catch(() => ({})) as { error?: string; message?: string };
      if (!response.ok) {
        setError(data.error || "Sign in as the store owner, then request store closure.");
        return;
      }
      setMessage(data.message || "The store is closed. You can delete your login now.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <h2>Close the store</h2>
      <p>If you are the only owner, sign in and request store closure before you delete your login. Closing the store stops a paid plan when billing is set up. Inventory records stay with the shop.</p>
      <button className="btn primary" type="button" disabled={busy} onClick={() => { void requestClosure(); }}>
        Request store closure
      </button>
      {error ? <p className="field-error">{error}</p> : null}
      {message ? <p className="banner match" role="status">{message}</p> : null}
    </section>
  );
}
