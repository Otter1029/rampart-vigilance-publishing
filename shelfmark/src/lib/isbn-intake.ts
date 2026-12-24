// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { completeIsbnEntry } from "./isbn";

export const ISBN_MOVED_TITLE_MESSAGE = "Enter the book title — we moved that ISBN into the ISBN box.";

export function isbnBoxTitleError(input: {
  source: "title" | "isbn";
  title: string;
  catalogTitle: string | null;
}): string {
  if (input.catalogTitle && input.catalogTitle.trim() && !completeIsbnEntry(input.catalogTitle)) return "";
  if (input.source === "title" || completeIsbnEntry(input.title)) return ISBN_MOVED_TITLE_MESSAGE;
  return "";
}
