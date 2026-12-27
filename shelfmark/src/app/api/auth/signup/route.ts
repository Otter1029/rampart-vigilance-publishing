// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { readJson, text } from "@/lib/http";
import { signUpStoreOwner } from "@/lib/owner-signup";
import { requireSameOrigin } from "@/lib/request-guard";
import { ensureStoreReady } from "@/lib/seed";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!(await requireSameOrigin(request))) {
    return Response.json({ error: "This request did not come from the CypressBound app." }, { status: 403 });
  }
  await ensureStoreReady();
  const body = await readJson(request);
  return signUpStoreOwner(request, {
    name: text(body.name),
    email: text(body.email),
    password: typeof body.password === "string" ? body.password : "",
    confirm: typeof body.confirm === "string" ? body.confirm : "",
    agreed: body.agreed === true,
  });
}
