// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { redirect } from "next/navigation";
import { SignupGate } from "@/components/SignupGate";
import { incomingRequest } from "@/lib/incoming-request";
import { singleStorePilotOn } from "@/lib/pilot";
import { ensureStoreReady } from "@/lib/seed";
import { resolveRequestIdentity } from "@/lib/staff-auth";

export const dynamic = "force-dynamic";

export default async function SignupPage() {
  await ensureStoreReady();
  const identity = await resolveRequestIdentity(await incomingRequest("/signup"));
  if (!(identity instanceof Response)) redirect("/");
  return <SignupGate pilotOn={singleStorePilotOn()} />;
}
