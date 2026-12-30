// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { readJson, text } from "@/lib/http";
import { requireSameOrigin } from "@/lib/request-guard";
import { ensureStoreReady } from "@/lib/seed";
import { resetPasswordWithRecovery } from "@/lib/staff-recovery";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!(await requireSameOrigin(request))) {
    return Response.json({ error: "This request did not come from the CypressBound app." }, { status: 403 });
  }
  await ensureStoreReady();
  const body = await readJson(request);
  const answers = Array.isArray(body.answers) ? body.answers.map((item) => (typeof item === "string" ? item : "")) : [];
  return resetPasswordWithRecovery(request, {
    email: text(body.email),
    answers,
    password: typeof body.password === "string" ? body.password : "",
  });
}
