// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { assertWritable, canApprove, withSession } from "@/lib/auth";
import { json } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
    return withSession(request, async (session) => {
    const blocked = assertWritable(session);
    if (blocked) return blocked;
    if (!canApprove(session.role)) return json({ error: "Only an owner or manager can push the catalog to Square." }, 403);
    return json({
      pushed: 0,
      skipped: "Preview the Square sync wizard and approve the dry-run before any catalog write.",
    });
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
