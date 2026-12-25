// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { withSession } from "@/lib/auth";
import { json } from "@/lib/http";
import { requireManager } from "@/lib/staff";
import { linkSquareCatalogBySkuOrName } from "@/lib/square-sales";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return withSession(request, async (session) => {
    const blocked = requireManager(session);
    if (blocked) return blocked;
    const result = await linkSquareCatalogBySkuOrName(session.store.id);
    return json(result);
  });
}
