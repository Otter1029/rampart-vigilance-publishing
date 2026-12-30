// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.

export type ShareKind = "NEW_ARRIVAL" | "STAFF_PICK" | "ANNOUNCEMENT";
export type HandoffTarget = "META" | "FACEBOOK" | "X" | "BUFFER" | "WEBHOOK";

export function defaultCaption(input: {
  kind: ShareKind;
  storeName: string;
  title: string;
  author?: string | null;
  detail?: string | null;
}): string {
  const heading = input.kind === "STAFF_PICK" ? "Staff pick" : input.kind === "ANNOUNCEMENT" ? "Store note" : "New arrival";
  const byline = input.author ? ` by ${input.author}` : "";
  const extra = input.detail ? ` ${input.detail}` : "";
  return `${heading} at ${input.storeName}: ${input.title}${byline}.${extra}`.trim();
}

export function handoffUrl(target: HandoffTarget, caption: string): string {
  const text = encodeURIComponent(caption);
  if (target === "X") return `https://x.com/intent/post?text=${text}`;
  if (target === "FACEBOOK") return "https://www.facebook.com/";
  if (target === "META") return "https://business.facebook.com/latest/composer";
  return "";
}

export function assertDraftOnly(locked: boolean): void {
  if (locked !== true) {
    throw new Error("Social connectors stay draft-only. Unapproved auto-posting is locked off.");
  }
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
