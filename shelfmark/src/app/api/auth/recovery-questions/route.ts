// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { readJson, text } from "@/lib/http";
import { requireSameOrigin } from "@/lib/request-guard";
import { ensureStoreReady } from "@/lib/seed";
import { loadRecoveryQuestions, readSignedInRecovery, saveSignedInRecovery } from "@/lib/staff-recovery";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  await ensureStoreReady();
  return readSignedInRecovery(request);
}

export async function POST(request: Request) {
  if (!(await requireSameOrigin(request))) {
    return Response.json({ error: "This request did not come from the CypressBound app." }, { status: 403 });
  }
  await ensureStoreReady();
  const body = await readJson(request);
  if (body.action === "save") {
    const questions = Array.isArray(body.questions) ? body.questions : [];
    return saveSignedInRecovery(request, {
      questions: questions.map((item) => {
        const row = item && typeof item === "object" ? item as { key?: unknown; answer?: unknown } : {};
        return {
          key: typeof row.key === "string" ? row.key : "",
          answer: typeof row.answer === "string" ? row.answer : "",
        };
      }),
      currentPassword: typeof body.current_password === "string" ? body.current_password : "",
    });
  }
  return loadRecoveryQuestions(request, text(body.email));
}
