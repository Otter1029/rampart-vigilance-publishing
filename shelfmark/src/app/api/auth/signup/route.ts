// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { requireIdentity, requireTeamRole } from "../../../../../cursor/identity";
import { readJson, text } from "@/lib/http";
import { signUpStoreOwner } from "@/lib/owner-signup";
import { requireSameOrigin } from "@/lib/request-guard";
import { ensureStoreReady } from "@/lib/seed";

export const dynamic = "force-dynamic";

function signedInPersonRequired(): Response {
  return Response.json(
    { error: "Sign in with your team account to create a bookstore." },
    { status: 403, headers: { "cache-control": "private, no-store" } },
  );
}

export async function POST(request: Request) {
  if (!(await requireSameOrigin(request))) {
    return Response.json({ error: "This request did not come from the CypressBound app." }, { status: 403 });
  }
  const identity = await requireIdentity(request);
  if (identity instanceof Response) return identity;
  if (identity.kind !== "person") return signedInPersonRequired();
  if (identity.appVisibility === "team") {
    const member = requireTeamRole(identity, ["admin", "member"]);
    if (member instanceof Response) return member;
  } else if (identity.appVisibility !== "private") {
    return signedInPersonRequired();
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
