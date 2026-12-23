// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { mapBinding, publicationYear } from "./isbn";
import { dollarsToCents } from "./money";

export type BookMetadata = {
  title: string;
  subtitle: string | null;
  author: string | null;
  publisher: string | null;
  publication_year: number | null;
  binding: string | null;
  cover_url: string | null;
  category: string | null;
  list_price_cents: number | null;
  metadata_source: "open_library" | "google_books" | "manual";
};

const FETCH_MS = 6000;

const COVER_HOSTS = new Set([
  "covers.openlibrary.org",
  "books.google.com",
  "books.googleusercontent.com",
  "lh3.googleusercontent.com",
  "images-na.ssl-images-amazon.com",
]);

export function safeCoverUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return null;
    if (!COVER_HOSTS.has(url.hostname)) return null;
    return url.toString();
  } catch {
    return null;
  }
}

async function getJson(url: string): Promise<unknown | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_MS);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { accept: "application/json", "user-agent": "CypressBound/1.0 (Rampart Vigilance Publishing LLC)" },
      cache: "no-store",
    });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

export async function lookupIsbn(isbn13: string, googleKey?: string | null): Promise<BookMetadata | null> {
  if (!/^(978|979)\d{10}$/.test(isbn13)) return null;
  const openLibrary = await lookupOpenLibrary(isbn13);
  if (openLibrary) return openLibrary;
  return lookupGoogleBooks(isbn13, googleKey);
}

async function lookupOpenLibrary(isbn13: string): Promise<BookMetadata | null> {
  const url = `https://openlibrary.org/api/books?bibkeys=ISBN:${isbn13}&format=json&jscmd=data`;
  const payload = asRecord(await getJson(url));
  const book = payload ? asRecord(payload[`ISBN:${isbn13}`]) : null;
  if (!book || typeof book.title !== "string") return null;
  const authors = Array.isArray(book.authors)
    ? book.authors.map((author) => asRecord(author)?.name).filter((name): name is string => typeof name === "string")
    : [];
  const publishers = Array.isArray(book.publishers)
    ? book.publishers.map((publisher) => asRecord(publisher)?.name).filter((name): name is string => typeof name === "string")
    : [];
  const subjects = Array.isArray(book.subjects)
    ? book.subjects.map((subject) => asRecord(subject)?.name).filter((name): name is string => typeof name === "string")
    : [];
  const cover = asRecord(book.cover);
  const coverUrl = typeof cover?.medium === "string" ? cover.medium : typeof cover?.large === "string" ? cover.large : null;
  return {
    title: book.title,
    subtitle: typeof book.subtitle === "string" ? book.subtitle : null,
    author: authors.join(", ") || null,
    publisher: publishers[0] ?? null,
    publication_year: publicationYear(typeof book.publish_date === "string" ? book.publish_date : null),
    binding: mapBinding(typeof book.physical_format === "string" ? book.physical_format : null),
    cover_url: safeCoverUrl(coverUrl),
    category: subjects[0] ?? null,
    list_price_cents: null,
    metadata_source: "open_library",
  };
}

async function lookupGoogleBooks(isbn13: string, googleKey?: string | null): Promise<BookMetadata | null> {
  const key = googleKey?.trim() || process.env.GOOGLE_BOOKS_API_KEY?.trim() || "";
  const params = new URLSearchParams({ q: `isbn:${isbn13}` });
  if (key) params.set("key", key);
  const payload = asRecord(await getJson(`https://www.googleapis.com/books/v1/volumes?${params.toString()}`));
  const items = payload && Array.isArray(payload.items) ? payload.items : [];
  const first = asRecord(items[0]);
  const info = first ? asRecord(first.volumeInfo) : null;
  if (!info || typeof info.title !== "string") return null;
  const authors = Array.isArray(info.authors) ? info.authors.filter((name): name is string => typeof name === "string") : [];
  const categories = Array.isArray(info.categories) ? info.categories.filter((name): name is string => typeof name === "string") : [];
  const images = asRecord(info.imageLinks);
  const sale = first ? asRecord(first.saleInfo) : null;
  const list = sale ? asRecord(sale.listPrice) : null;
  const retail = sale ? asRecord(sale.retailPrice) : null;
  const amount = typeof list?.amount === "number" ? list.amount : typeof retail?.amount === "number" ? retail.amount : null;
  const thumb = typeof images?.thumbnail === "string" ? images.thumbnail.replace("http://", "https://") : null;
  return {
    title: info.title,
    subtitle: typeof info.subtitle === "string" ? info.subtitle : null,
    author: authors.join(", ") || null,
    publisher: typeof info.publisher === "string" ? info.publisher : null,
    publication_year: publicationYear(typeof info.publishedDate === "string" ? info.publishedDate : null),
    binding: null,
    cover_url: safeCoverUrl(thumb),
    category: categories[0] ?? null,
    list_price_cents: amount === null ? null : dollarsToCents(amount),
    metadata_source: "google_books",
  };
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
