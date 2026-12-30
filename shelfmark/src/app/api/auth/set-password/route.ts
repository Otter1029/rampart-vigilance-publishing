// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { readJson, text } from "@/lib/http";
import { requireSameOrigin } from "@/lib/request-guard";
import { ensureStoreReady } from "@/lib/seed";
import { consumePasswordToken, setSignedInPassword } from "@/lib/staff-auth";
import { rejectIfIpLimited } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!(await requireSameOrigin(request))) {
    return Response.json({ error: "This request did not come from the CypressBound app." }, { status: 403 });
  }
  await ensureStoreReady();
  const limited = await rejectIfIpLimited(request, "staff-set-password-ip", 12);
  if (limited) return limited;
  const body = await readJson(request);
  const token = text(body.token);
  if (token) {
    return consumePasswordToken(token, typeof body.password === "string" ? body.password : "");
  }
  return setSignedInPassword(
    request,
    typeof body.password === "string" ? body.password : "",
    typeof body.current_password === "string" ? body.current_password : "",
  );
}
