// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { csrfFetch } from "@/lib/csrf-fetch";

export type PendingInvite = {
  store_id: string;
  slug: string;
  display_name: string;
  role: string;
};

export function PendingInvitesCard({
  invites,
  onAccepted,
  onError,
}: {
  invites: PendingInvite[];
  onAccepted: () => void;
  onError: (value: string) => void;
}) {
  if (invites.length === 0) return null;
  return (
    <section className="card pending-invites-card">
      <h2>Store invites</h2>
      <p className="muted">You already have a CypressBound password. Accept a store invite to join that store.</p>
      <ul>
        {invites.map((invite) => (
          <li key={invite.store_id}>
            <strong>{invite.display_name}</strong> · {invite.role === "CO_OWNER_MANAGER" ? "Manager" : "Clerk"}
            {" "}
            <button
              className="btn copper"
              type="button"
              onClick={() => {
                void csrfFetch("/api/staff/pending", {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({ store_id: invite.store_id }),
                }).then(async (response) => {
                  const data = await response.json().catch(() => ({})) as { error?: string };
                  if (!response.ok) throw new Error(data.error || "Could not accept that invite.");
                  onAccepted();
                }).catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not accept that invite."));
              }}
            >
              Accept invite
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
