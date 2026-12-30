// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { matrixQuote } from "./buyback-matrix";

export const BUYBACK_CATEGORIES = [
  "HILL_COUNTRY_TEXAS_HISTORY",
  "MILITARY_VETERAN_NONFICTION",
  "WESTERNS",
  "POPULAR_FICTION_MYSTERY_SCIFI",
  "CLASSICS_LITERARY",
  "KIDS_YA",
  "OTHER",
] as const;

export type BuybackCategory = (typeof BUYBACK_CATEGORIES)[number];
export type UsedGrade = "LN" | "VG" | "G" | "A" | "REJECT_DONATE";

const HIGH_DEMAND = new Set<BuybackCategory>([
  "HILL_COUNTRY_TEXAS_HISTORY",
  "MILITARY_VETERAN_NONFICTION",
  "WESTERNS",
]);

const BANDS = [500, 1000, 1500, 2000, 2500, 3000, 4000, 5000];

export function nearestBand(listCents: number): number {
  if (listCents >= 5000) return 5000;
  let best = BANDS[0];
  for (const band of BANDS) {
    if (Math.abs(band - listCents) < Math.abs(best - listCents)) best = band;
  }
  return best;
}

export function suggestCategory(title: string, category?: string | null): BuybackCategory {
  const text = `${title} ${category ?? ""}`.toLowerCase();
  if (/(texas|hill country|texana|lone star|san antonio|austin)/.test(text)) return "HILL_COUNTRY_TEXAS_HISTORY";
  if (/(military|veteran|army|navy|marine|war |battle|soldier)/.test(text)) return "MILITARY_VETERAN_NONFICTION";
  if (/(western|cowboy|frontier)/.test(text)) return "WESTERNS";
  if (/(juvenile|children|kids|young adult|ya )/.test(text)) return "KIDS_YA";
  if (/(classic|literature|literary)/.test(text)) return "CLASSICS_LITERARY";
  if (/(fiction|mystery|science fiction|sci-fi|thriller|romance)/.test(text)) return "POPULAR_FICTION_MYSTERY_SCIFI";
  return "OTHER";
}

function shelfFromBand(band: number, grade: UsedGrade, category: BuybackCategory): number {
  if (grade === "A" || grade === "REJECT_DONATE") {
    if (band <= 1000) return 100;
    if (band <= 2000) return 200;
    return 300;
  }
  const high = HIGH_DEMAND.has(category);
  const ratio = grade === "LN" ? (high ? 0.8 : 0.6) : grade === "VG" ? (high ? 0.7 : 0.5) : high ? 0.5 : 0.4;
  const raw = Math.round(band * ratio);
  const tiers = [100, 200, 300, 400, 500, 600, 800, 1000];
  if (raw > 1000) return raw;
  let chosen = tiers[0];
  for (const tier of tiers) {
    if (tier <= raw) chosen = tier;
  }
  return chosen;
}

export function stickerForPrice(priceCents: number): { tier: string; squareSku: string; label: string } {
  if (priceCents > 1000) return { tier: "SPECIAL_OVER_10", squareSku: "TPP-USED-SPECIAL", label: "Special (over $10)" };
  const map: Record<number, { tier: string; squareSku: string; label: string }> = {
    100: { tier: "RED_1", squareSku: "TPP-USED-RED", label: "Red $1" },
    200: { tier: "ORANGE_2", squareSku: "TPP-USED-ORANGE", label: "Orange $2" },
    300: { tier: "YELLOW_3", squareSku: "TPP-USED-YELLOW", label: "Yellow $3" },
    400: { tier: "GREEN_4", squareSku: "TPP-USED-GREEN", label: "Green $4" },
    500: { tier: "BLUE_5", squareSku: "TPP-USED-BLUE", label: "Blue $5" },
    600: { tier: "TEAL_6", squareSku: "TPP-USED-TEAL", label: "Teal $6" },
    800: { tier: "PURPLE_8", squareSku: "TPP-USED-PURPLE", label: "Purple $8" },
    1000: { tier: "PINK_10", squareSku: "TPP-USED-PINK", label: "Pink $10" },
  };
  return map[priceCents] ?? { tier: "SPECIAL_OVER_10", squareSku: "TPP-USED-SPECIAL", label: "Special (over $10)" };
}

export type BuybackQuote = {
  accepted: boolean;
  grade: UsedGrade;
  category: BuybackCategory;
  bandCents: number;
  shelfPriceCents: number;
  sticker: ReturnType<typeof stickerForPrice>;
  creditRateBps: number;
  cashRateBps: number;
  creditCents: number;
  cashCents: number;
  cashEligible: boolean;
  duplicateCapHit: boolean;
  listPriceAssumed: boolean;
  note: string;
};

export function quoteBuyback(input: {
  grade: UsedGrade;
  category: BuybackCategory;
  listCents: number;
  onHand: number;
  duplicateCap?: number;
  listPriceAssumed?: boolean;
}): BuybackQuote {
  const cap = input.duplicateCap ?? 2;
  const duplicateCapHit = input.onHand >= cap;
  const listPriceAssumed = input.listPriceAssumed === true || !input.listCents;
  if (input.grade === "REJECT_DONATE") {
    return {
      accepted: false,
      grade: input.grade,
      category: input.category,
      bandCents: nearestBand(input.listCents || 1500),
      shelfPriceCents: 0,
      sticker: stickerForPrice(0),
      creditRateBps: 0,
      cashRateBps: 0,
      creditCents: 0,
      cashCents: 0,
      cashEligible: false,
      duplicateCapHit,
      listPriceAssumed,
      note: "Rejected for donation. Payout is $0.00.",
    };
  }
  if (listPriceAssumed) {
    return {
      accepted: false,
      grade: input.grade,
      category: input.category,
      bandCents: 0,
      shelfPriceCents: 0,
      sticker: stickerForPrice(0),
      creditRateBps: 0,
      cashRateBps: 0,
      creditCents: 0,
      cashCents: 0,
      cashEligible: false,
      duplicateCapHit,
      listPriceAssumed: true,
      note: "List price not found. Enter a list price before this book can be accepted.",
    };
  }
  const bandCents = nearestBand(Math.max(input.listCents, 500));
  const matrixCategory = input.category === "OTHER" ? "CLASSICS_LITERARY" : input.category;
  const matrix = input.grade === "A" ? null : matrixQuote(matrixCategory, input.grade, bandCents);
  let shelfPriceCents = matrix?.shelfCents ?? shelfFromBand(bandCents, input.grade, input.category);
  if (duplicateCapHit) shelfPriceCents = 100;
  const creditRateBps = matrix?.creditRateBps ?? 2500;
  const creditCents = duplicateCapHit ? Math.round((shelfPriceCents * creditRateBps) / 10000) : (matrix?.creditCents ?? Math.round((shelfPriceCents * creditRateBps) / 10000));
  const cashEligible = matrix ? matrix.cashEligible : false;
  const cashRateBps = cashEligible ? (matrix?.cashRateBps ?? 0) : 0;
  const cashCents = duplicateCapHit ? Math.round((shelfPriceCents * cashRateBps) / 10000) : (cashEligible ? (matrix?.cashCents ?? 0) : 0);
  const sticker = stickerForPrice(shelfPriceCents);
  if (matrix && !duplicateCapHit) sticker.label = matrix.stickerLabel;
  const note = duplicateCapHit
    ? `Already ${input.onHand} on hand (cap ${cap}). Accept only at the $1 tier if the shelf has room.`
    : cashEligible
      ? "Store credit is the default. Cash needs owner approval and a verified comp of $25 or more."
      : "Store credit only. Cash is reserved for owner-approved comps of $25 or more.";
  return {
    accepted: true,
    grade: input.grade,
    category: input.category,
    bandCents,
    shelfPriceCents,
    sticker,
    creditRateBps,
    cashRateBps,
    creditCents,
    cashCents,
    cashEligible,
    duplicateCapHit,
    listPriceAssumed,
    note,
  };
}

export function payoutTotals(
  payout: string,
  lines: Array<{ accepted: boolean; creditCents: number; cashCents: number }>,
): { creditCents: number; cashCents: number } {
  const accepted = lines.filter((line) => line.accepted);
  if (payout === "CASH_EXCEPTION") {
    return { creditCents: 0, cashCents: accepted.reduce((sum, line) => sum + line.cashCents, 0) };
  }
  return { creditCents: accepted.reduce((sum, line) => sum + line.creditCents, 0), cashCents: 0 };
}

export function estimateOnlineNet(priceCents: number): number {
  const fees = Math.round(priceCents * 0.15) + 450;
  return priceCents - fees;
}

export function conditionLabel(grade: string | null | undefined): string {
  switch (grade) {
    case "NEW":
      return "New";
    case "LN":
      return "Like New";
    case "VG":
      return "Very Good";
    case "G":
      return "Good";
    case "A":
      return "Acceptable";
    default:
      return grade ?? "";
  }
}

export function listingCopy(item: {
  title: string;
  author?: string | null;
  condition_grade?: string | null;
  publisher?: string | null;
  publication_year?: number | null;
  binding?: string | null;
}): string {
  const grade = conditionLabel(item.condition_grade);
  const who = item.author ? ` by ${item.author}` : "";
  const pub = [item.publisher, item.publication_year].filter(Boolean).join(", ");
  return `${item.title}${who}. ${grade} condition${item.binding ? `, ${item.binding.replaceAll("_", " ")}` : ""}.${pub ? ` ${pub}.` : ""} Ships from an independent bookstore.`;
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
