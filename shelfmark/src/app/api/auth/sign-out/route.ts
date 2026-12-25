// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { requireSameOrigin } from "@/lib/request-guard";
import { signOutStaff } from "@/lib/staff-auth";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!(await requireSameOrigin(request))) {
    return Response.json({ error: "This request did not come from the CypressBound app." }, { status: 403 });
  }
  return signOutStaff(request);
}
