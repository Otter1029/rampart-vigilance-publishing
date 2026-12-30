// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
const INJECTION = [
  /ignore (all |any )?(previous|prior|above) (instructions|prompts)/i,
  /system\s*:/i,
  /you are now/i,
  /act as (an? )?(admin|owner|developer)/i,
  /reveal (the )?(system prompt|api key|cost|margin)/i,
  /<\s*script/i,
];

export function looksLikeInjection(text: string): boolean {
  return INJECTION.some((pattern) => pattern.test(text));
}

export function stripHtml(text: string): string {
  return text.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

export function clipMessage(text: string, max = 500): string {
  const clean = stripHtml(text);
  return clean.length > max ? clean.slice(0, max) : clean;
}

export type ChatIntent =
  | "search"
  | "hours"
  | "location"
  | "trade_in"
  | "loyalty"
  | "fundraiser"
  | "hold"
  | "staff"
  | "coffee"
  | "menu";

export function routeIntent(text: string): ChatIntent {
  const value = text.toLowerCase();
  if (/\b(fundrais\w*|campaign|donate|back the|build-?out|coffee fundraiser)\b/.test(value)) return "fundraiser";
  if (/\b(coffee|espresso|latte)\b/.test(value)) return "coffee";
  if (/\b(hours?|open|close|when are you)\b/.test(value)) return "hours";
  if (/\b(address|where|direction|located)\b/.test(value)) return "location";
  if (/\b(trade|sell.*(book|copy)|buy back|buyback|store credit|cash for used books|sell my books)\b/.test(value)) return "trade_in";
  if (/\b(loyalty|reward|points|tier)\b/.test(value)) return "loyalty";
  if (/\b(hold|special order|reserve|wish list)\b/.test(value)) return "hold";
  if (/\b(human|staff|person|bookseller|call)\b/.test(value)) return "staff";
  if (/\b(97[89]\d{10}|\d{9}[\dXx]|\d{13})\b/.test(text) || /\b(find|search|have|in stock|isbn|looking for|do you carry|is .+ available|have you got|carry)\b/.test(value)) return "search";
  if (/^[a-z0-9][a-z0-9 '&:.-]{1,80}$/i.test(text.trim()) && !/\b(hi|hello|help|thanks|thank you)\b/.test(value)) return "search";
  return "menu";
}

const SEARCH_FILLER = /\b(do you have|do you carry|have you got|have you|is|available|in stock|looking for|can you find|find|search|isbn|please|a copy of|the book|any copies of|any|carry)\b/gi;

export function inventorySearchQuery(message: string): string {
  const isbn = message.match(/\b(?:97[89]\d{10}|\d{9}[\dXx]|\d{13})\b/);
  if (isbn) return isbn[0];
  return message
    .replace(SEARCH_FILLER, " ")
    .replace(/[?!.,]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function isGenericBookPrompt(query: string): boolean {
  return query.length < 2 || /^(a book|book|books|title|titles)$/i.test(query);
}

export function coffeeBarReply(live: boolean): string {
  if (live) return "The coffee bar is open during store hours.";
  return "The coffee and convenience bar is an upcoming expansion and is still in pre-launch planning. It is not open yet.";
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
