// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.

export type NewsletterBook = {
  id: string;
  title: string;
  author: string | null;
  price_cents: number | null;
};

export type NewsletterEvent = {
  title: string;
  date_text: string;
  note: string;
};

export type NewsletterPreviewInput = {
  storeName: string;
  address: string;
  primary: string;
  accent: string;
  surface: string;
  ink: string;
  subject: string;
  body: string;
  books: NewsletterBook[];
  events: NewsletterEvent[];
  unsubscribeUrl: string;
};

export function escapeNewsletterHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function money(cents: number | null): string {
  if (cents === null || cents === undefined) return "";
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
}

function paragraphs(body: string): string {
  return body
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => `<p>${escapeNewsletterHtml(block).replace(/\n/g, "<br />")}</p>`)
    .join("");
}

export function renderNewsletterPreviewHtml(input: NewsletterPreviewInput): string {
  const books = input.books.length
    ? `<section><h2>Featured books</h2><ul>${input.books.map((book) => {
      const author = book.author ? ` by ${escapeNewsletterHtml(book.author)}` : "";
      const price = money(book.price_cents);
      return `<li><strong>${escapeNewsletterHtml(book.title)}</strong>${author}${price ? ` · ${escapeNewsletterHtml(price)}` : ""}</li>`;
    }).join("")}</ul></section>`
    : "";
  const events = input.events.length
    ? `<section><h2>Store events</h2><ul>${input.events.map((event) => {
      const when = event.date_text ? ` · ${escapeNewsletterHtml(event.date_text)}` : "";
      const note = event.note ? `<div>${escapeNewsletterHtml(event.note)}</div>` : "";
      return `<li><strong>${escapeNewsletterHtml(event.title)}</strong>${when}${note}</li>`;
    }).join("")}</ul></section>`
    : "";
  const subject = escapeNewsletterHtml(input.subject || "Your newsletter");
  const storeName = escapeNewsletterHtml(input.storeName);
  const address = escapeNewsletterHtml(input.address);
  const unsubscribe = escapeNewsletterHtml(input.unsubscribeUrl);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8" /><title>${subject}</title></head>
<body style="margin:0;background:${escapeNewsletterHtml(input.surface)};color:${escapeNewsletterHtml(input.ink)};font-family:Georgia,serif;">
  <article style="max-width:640px;margin:0 auto;padding:24px;">
    <header style="background:${escapeNewsletterHtml(input.primary)};color:#fff;padding:18px 20px;border-radius:12px;">
      <p style="margin:0;letter-spacing:0.04em;color:${escapeNewsletterHtml(input.accent)};">Newsletter</p>
      <h1 style="margin:6px 0 0;font-size:28px;">${storeName}</h1>
    </header>
    <h2 style="margin:22px 0 8px;">${subject}</h2>
    ${paragraphs(input.body || "Your note to readers will show here.")}
    ${books}
    ${events}
    <footer style="margin-top:28px;padding-top:16px;border-top:2px solid ${escapeNewsletterHtml(input.accent)};font-size:14px;">
      <p>${storeName}</p>
      <p>${address}</p>
      <p>You are receiving this because you asked for store news.</p>
      <p><a href="${unsubscribe}">Unsubscribe</a></p>
    </footer>
  </article>
</body></html>`;
}

export function deliveryNote(mode: string | null | undefined): string {
  if (mode === "PROVIDER") return "Sent through the store email sender.";
  if (mode === "CSV_EXPORT") return "Saved for a CSV audience export.";
  if (mode === "LOCAL_LOG") {
    return "Saved in Sent Campaign History. No outside email went out. Export the subscribed list as CSV, or connect an email sender when you are ready.";
  }
  return "Draft saved. It has not been sent.";
}
