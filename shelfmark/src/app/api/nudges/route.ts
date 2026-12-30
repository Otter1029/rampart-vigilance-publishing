// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { withSession } from "@/lib/auth";
import { json } from "@/lib/http";
import { loadStoreNudges } from "@/lib/nudges";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
    return withSession(request, async (session) => {
    const nudges = await loadStoreNudges(session.store.id);
    return json({ nudges });
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
