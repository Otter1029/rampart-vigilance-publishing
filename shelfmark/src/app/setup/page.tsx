// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { redirect } from "next/navigation";
import { StoreSetupWizard } from "@/components/StoreSetupWizard";
import { requireSession } from "@/lib/auth";
import { incomingRequest } from "@/lib/incoming-request";
import { ensureStoreReady } from "@/lib/seed";

export const dynamic = "force-dynamic";

export default async function SetupPage() {
  await ensureStoreReady();
  const session = await requireSession(await incomingRequest("/setup"));
  if (session instanceof Response) redirect("/sign-in");
  if (session.role !== "OWNER") redirect("/");
  return <StoreSetupWizard />;
}
