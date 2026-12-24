// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { json } from "@/lib/http";
import { isbnOnlyValue, lookupCatalogBook } from "@/lib/special-orders";
import { requireCounterStaff } from "@/lib/staff-roles";
import { withStaffStore } from "@/lib/staff-store";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return withStaffStore(request, false, async (session) => {
    const blocked = requireCounterStaff(session);
    if (blocked) return blocked;
    const isbn = isbnOnlyValue(new URL(request.url).searchParams.get("isbn") ?? "");
    if (!isbn) return json({ error: "Enter a valid book ISBN." }, 400);
    const book = await lookupCatalogBook(session.storeId, isbn);
    return json({
      isbn_13: isbn,
      title: book?.title && !isbnOnlyValue(book.title) ? book.title : null,
      author: book?.author ?? null,
    });
  });
}
