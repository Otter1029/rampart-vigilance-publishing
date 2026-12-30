// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { CypressboundApp } from "@/components/CypressboundApp";
import { PublicFrontDoor } from "@/components/PublicFrontDoor";
import { incomingRequest } from "@/lib/incoming-request";
import { singleStorePilotOn } from "@/lib/pilot";
import { ensureStoreReady } from "@/lib/seed";
import { resolveRequestIdentity } from "@/lib/staff-auth";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "CypressBound",
  description: "Inventory, used-book trade-ins, counter checkout, wholesale receiving, special orders, and reader newsletters for independent bookstores.",
};

export default async function HomePage() {
  await ensureStoreReady();
  const identity = await resolveRequestIdentity(await incomingRequest("/"));
  if (identity instanceof Response) {
    return <PublicFrontDoor pilotOn={singleStorePilotOn()} />;
  }
  return <CypressboundApp />;
}
