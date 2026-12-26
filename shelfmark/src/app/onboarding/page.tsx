// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { csrfFetch } from "@/lib/csrf-fetch";
import { useEffect, useState } from "react";
import { OnboardingWizard } from "@/components/m9/OnboardingWizard";

export default function OnboardingPage() {
  const [state, setState] = useState<{
    flagshipOpen: boolean;
    canClaimFlagship: boolean;
    viewerEmail: string;
    viewerName: string;
  } | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    csrfFetch("/api/onboarding")
      .then(async (response) => {
        const data = await response.json() as {
          flagshipOpen?: boolean;
          canClaimFlagship?: boolean;
          viewerEmail?: string;
          viewerName?: string;
          error?: string;
          needsSignIn?: boolean;
        };
        if (response.status === 401 || data.needsSignIn || !(data.viewerEmail ?? "").trim()) {
          setSignedOut(true);
          return;
        }
        if (!response.ok) throw new Error(data.error || "Could not load onboarding.");
        setState({
          flagshipOpen: Boolean(data.flagshipOpen),
          canClaimFlagship: Boolean(data.canClaimFlagship),
          viewerEmail: (data.viewerEmail ?? "").trim(),
          viewerName: (data.viewerName ?? "").trim(),
        });
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Could not load onboarding."));
  }, []);

  if (signedOut) {
    if (typeof window !== "undefined") window.location.replace("/sign-in");
    return <main className="shell"><p className="muted">Opening staff sign-in…</p></main>;
  }
  if (error) return <main className="shell"><div className="banner">{error}</div></main>;
  if (!state) return <main className="shell"><p className="muted">Loading bookstore setup…</p></main>;
  return (
    <OnboardingWizard
      flagshipOpen={state.flagshipOpen}
      canClaimFlagship={state.canClaimFlagship}
      viewerEmail={state.viewerEmail}
      viewerName={state.viewerName}
      onDone={() => { window.location.href = "/"; }}
    />
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
