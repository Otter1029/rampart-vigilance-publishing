// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { useEffect, useState } from "react";
import { OnboardingWizard } from "@/components/m9/OnboardingWizard";

export default function OnboardingPage() {
  const [state, setState] = useState<{ flagshipOpen: boolean; canClaimFlagship: boolean } | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/onboarding")
      .then(async (response) => {
        const data = await response.json() as { flagshipOpen?: boolean; canClaimFlagship?: boolean; error?: string };
        if (!response.ok) throw new Error(data.error || "Could not load onboarding.");
        setState({ flagshipOpen: Boolean(data.flagshipOpen), canClaimFlagship: Boolean(data.canClaimFlagship) });
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Could not load onboarding."));
  }, []);

  if (error) return <main className="shell"><div className="banner">{error}</div></main>;
  if (!state) return <main className="shell"><p className="muted">Loading bookstore setup…</p></main>;
  return <OnboardingWizard flagshipOpen={state.flagshipOpen} canClaimFlagship={state.canClaimFlagship} onDone={() => { window.location.href = "/"; }} />;
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
