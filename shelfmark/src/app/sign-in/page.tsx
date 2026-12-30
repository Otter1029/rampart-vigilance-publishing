// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { redirect } from "next/navigation";
import { SignInGate } from "@/components/SignInGate";
import { incomingRequest } from "@/lib/incoming-request";
import { ensureStoreReady } from "@/lib/seed";
import { resolveRequestIdentity } from "@/lib/staff-auth";

export const dynamic = "force-dynamic";

export default async function SignInPage() {
  await ensureStoreReady();
  const identity = await resolveRequestIdentity(await incomingRequest("/sign-in"));
  if (!(identity instanceof Response)) redirect("/");
  return <SignInGate />;
}
