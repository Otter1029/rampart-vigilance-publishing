// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { canApprove } from "@/lib/auth";
import { commitCatalogImport, parseCsv, previewCatalogImport, type ImportRowInput } from "@/lib/catalog-import";
import { json, readJson, text } from "@/lib/http";
import { requireStaffStore } from "@/lib/staff-store";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const session = await requireStaffStore(request, true);
  if (session instanceof Response) return session;
  if (!canApprove(session.role)) return json({ error: "Only an owner or manager can import catalog rows." }, 403);
  const body = await readJson(request);
  const csv = text(body.csv);
  const rows = Array.isArray(body.rows) ? body.rows as ImportRowInput[] : csv ? parseCsv(csv).rows : [];
  if (rows.length === 0) return json({ error: "Paste a CSV with a header row and at least one item." }, 400);
  if (rows.length > 500) return json({ error: "Import at most 500 rows at a time." }, 400);
  const dryRun = body.dry_run !== false;
  if (dryRun) {
    const preview = await previewCatalogImport(session.storeId, rows);
    return json({
      dry_run: true,
      preview,
      summary: {
        insert: preview.filter((row) => row.action === "INSERT").length,
        update: preview.filter((row) => row.action === "UPDATE").length,
        skip: preview.filter((row) => row.action === "SKIP").length,
      },
    });
  }
  const result = await commitCatalogImport(session.storeId, session.userSub, rows);
  return json({ dry_run: false, ...result });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
