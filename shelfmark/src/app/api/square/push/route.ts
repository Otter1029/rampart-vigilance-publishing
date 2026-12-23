// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { assertWritable, canApprove, requireSession } from "@/lib/auth";
import { json } from "@/lib/http";
import { pushCatalogToSquare } from "@/lib/square";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const session = await requireSession(request);
  if (session instanceof Response) return session;
  const blocked = assertWritable(session);
  if (blocked) return blocked;
  if (!canApprove(session.role)) return json({ error: "Only an owner or manager can push the catalog to Square." }, 403);
  try {
    const result = await pushCatalogToSquare(session.store.id);
    return json(result);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Square push failed." }, 502);
  }
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
