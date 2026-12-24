// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { readJson } from "@/lib/http";
import { requireSameOrigin } from "@/lib/request-guard";
import { ensureStoreReady } from "@/lib/seed";
import { setSignedInPassword } from "@/lib/staff-auth";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!(await requireSameOrigin(request))) {
    return Response.json({ error: "This request did not come from the CypressBound app." }, { status: 403 });
  }
  await ensureStoreReady();
  const body = await readJson(request);
  return setSignedInPassword(
    request,
    typeof body.password === "string" ? body.password : "",
    typeof body.current_password === "string" ? body.current_password : "",
  );
}
