// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
// Exact shelf, credit, and cash figures from 13-buyback-pricing-matrix.csv (144 rows).

export type MatrixGrade = "LN" | "VG" | "G";

export type MatrixQuote = {
  shelfCents: number;
  stickerLabel: string;
  creditRateBps: number;
  creditCents: number;
  cashEligible: boolean;
  cashRateBps: number;
  cashCents: number;
};

const ROWS: Array<[string, MatrixGrade, number, number, string, number, number, boolean, number, number]> = [
  ["HILL_COUNTRY_TEXAS_HISTORY", "LN", 500, 500, "Blue ($5)", 3000, 150, false, 0, 0],
  ["HILL_COUNTRY_TEXAS_HISTORY", "LN", 1000, 800, "Purple ($8)", 3000, 240, false, 0, 0],
  ["HILL_COUNTRY_TEXAS_HISTORY", "LN", 1500, 1000, "Pink ($10)", 3000, 300, false, 0, 0],
  ["HILL_COUNTRY_TEXAS_HISTORY", "LN", 2000, 1200, "Special (>$10)", 3000, 360, false, 0, 0],
  ["HILL_COUNTRY_TEXAS_HISTORY", "LN", 2500, 1500, "Special (>$10)", 3000, 450, true, 1500, 225],
  ["HILL_COUNTRY_TEXAS_HISTORY", "LN", 3000, 1800, "Special (>$10)", 3000, 540, true, 1500, 270],
  ["HILL_COUNTRY_TEXAS_HISTORY", "LN", 4000, 2200, "Special (>$10)", 3000, 660, true, 1500, 330],
  ["HILL_COUNTRY_TEXAS_HISTORY", "LN", 5000, 2800, "Special (>$10)", 3000, 840, true, 1500, 420],
  ["HILL_COUNTRY_TEXAS_HISTORY", "VG", 500, 500, "Blue ($5)", 3000, 150, false, 0, 0],
  ["HILL_COUNTRY_TEXAS_HISTORY", "VG", 1000, 600, "Teal ($6)", 3000, 180, false, 0, 0],
  ["HILL_COUNTRY_TEXAS_HISTORY", "VG", 1500, 1000, "Pink ($10)", 3000, 300, false, 0, 0],
  ["HILL_COUNTRY_TEXAS_HISTORY", "VG", 2000, 1200, "Special (>$10)", 3000, 360, false, 0, 0],
  ["HILL_COUNTRY_TEXAS_HISTORY", "VG", 2500, 1400, "Special (>$10)", 3000, 420, true, 1000, 140],
  ["HILL_COUNTRY_TEXAS_HISTORY", "VG", 3000, 1600, "Special (>$10)", 3000, 480, true, 1000, 160],
  ["HILL_COUNTRY_TEXAS_HISTORY", "VG", 4000, 2000, "Special (>$10)", 3000, 600, true, 1000, 200],
  ["HILL_COUNTRY_TEXAS_HISTORY", "VG", 5000, 2500, "Special (>$10)", 3000, 750, true, 1000, 250],
  ["HILL_COUNTRY_TEXAS_HISTORY", "G", 500, 400, "Green ($4)", 2500, 100, false, 0, 0],
  ["HILL_COUNTRY_TEXAS_HISTORY", "G", 1000, 600, "Teal ($6)", 2500, 150, false, 0, 0],
  ["HILL_COUNTRY_TEXAS_HISTORY", "G", 1500, 800, "Purple ($8)", 2500, 200, false, 0, 0],
  ["HILL_COUNTRY_TEXAS_HISTORY", "G", 2000, 1000, "Pink ($10)", 2500, 250, false, 0, 0],
  ["HILL_COUNTRY_TEXAS_HISTORY", "G", 2500, 1200, "Special (>$10)", 2500, 300, true, 1000, 120],
  ["HILL_COUNTRY_TEXAS_HISTORY", "G", 3000, 1400, "Special (>$10)", 2500, 350, true, 1000, 140],
  ["HILL_COUNTRY_TEXAS_HISTORY", "G", 4000, 1800, "Special (>$10)", 2500, 450, true, 1000, 180],
  ["HILL_COUNTRY_TEXAS_HISTORY", "G", 5000, 2200, "Special (>$10)", 2500, 550, true, 1000, 220],
  ["MILITARY_VETERAN_NONFICTION", "LN", 500, 400, "Green ($4)", 3000, 120, false, 0, 0],
  ["MILITARY_VETERAN_NONFICTION", "LN", 1000, 600, "Teal ($6)", 3000, 180, false, 0, 0],
  ["MILITARY_VETERAN_NONFICTION", "LN", 1500, 800, "Purple ($8)", 3000, 240, false, 0, 0],
  ["MILITARY_VETERAN_NONFICTION", "LN", 2000, 1000, "Pink ($10)", 3000, 300, false, 0, 0],
  ["MILITARY_VETERAN_NONFICTION", "LN", 2500, 1200, "Special (>$10)", 3000, 360, true, 1500, 180],
  ["MILITARY_VETERAN_NONFICTION", "LN", 3000, 1500, "Special (>$10)", 3000, 450, true, 1500, 225],
  ["MILITARY_VETERAN_NONFICTION", "LN", 4000, 1800, "Special (>$10)", 3000, 540, true, 1500, 270],
  ["MILITARY_VETERAN_NONFICTION", "LN", 5000, 2400, "Special (>$10)", 3000, 720, true, 1500, 360],
  ["MILITARY_VETERAN_NONFICTION", "VG", 500, 400, "Green ($4)", 3000, 120, false, 0, 0],
  ["MILITARY_VETERAN_NONFICTION", "VG", 1000, 600, "Teal ($6)", 3000, 180, false, 0, 0],
  ["MILITARY_VETERAN_NONFICTION", "VG", 1500, 800, "Purple ($8)", 3000, 240, false, 0, 0],
  ["MILITARY_VETERAN_NONFICTION", "VG", 2000, 1000, "Pink ($10)", 3000, 300, false, 0, 0],
  ["MILITARY_VETERAN_NONFICTION", "VG", 2500, 1200, "Special (>$10)", 3000, 360, true, 1000, 120],
  ["MILITARY_VETERAN_NONFICTION", "VG", 3000, 1400, "Special (>$10)", 3000, 420, true, 1000, 140],
  ["MILITARY_VETERAN_NONFICTION", "VG", 4000, 1600, "Special (>$10)", 3000, 480, true, 1000, 160],
  ["MILITARY_VETERAN_NONFICTION", "VG", 5000, 2200, "Special (>$10)", 3000, 660, true, 1000, 220],
  ["MILITARY_VETERAN_NONFICTION", "G", 500, 300, "Yellow ($3)", 2500, 75, false, 0, 0],
  ["MILITARY_VETERAN_NONFICTION", "G", 1000, 500, "Blue ($5)", 2500, 125, false, 0, 0],
  ["MILITARY_VETERAN_NONFICTION", "G", 1500, 600, "Teal ($6)", 2500, 150, false, 0, 0],
  ["MILITARY_VETERAN_NONFICTION", "G", 2000, 800, "Purple ($8)", 2500, 200, false, 0, 0],
  ["MILITARY_VETERAN_NONFICTION", "G", 2500, 1000, "Pink ($10)", 2500, 250, true, 1000, 100],
  ["MILITARY_VETERAN_NONFICTION", "G", 3000, 1200, "Special (>$10)", 2500, 300, true, 1000, 120],
  ["MILITARY_VETERAN_NONFICTION", "G", 4000, 1400, "Special (>$10)", 2500, 350, true, 1000, 140],
  ["MILITARY_VETERAN_NONFICTION", "G", 5000, 1800, "Special (>$10)", 2500, 450, true, 1000, 180],
  ["WESTERNS", "LN", 500, 300, "Yellow ($3)", 3000, 90, false, 0, 0],
  ["WESTERNS", "LN", 1000, 400, "Green ($4)", 3000, 120, false, 0, 0],
  ["WESTERNS", "LN", 1500, 600, "Teal ($6)", 3000, 180, false, 0, 0],
  ["WESTERNS", "LN", 2000, 800, "Purple ($8)", 3000, 240, false, 0, 0],
  ["WESTERNS", "LN", 2500, 1000, "Pink ($10)", 3000, 300, true, 1500, 150],
  ["WESTERNS", "LN", 3000, 1200, "Special (>$10)", 3000, 360, true, 1500, 180],
  ["WESTERNS", "LN", 4000, 1400, "Special (>$10)", 3000, 420, true, 1500, 210],
  ["WESTERNS", "LN", 5000, 1800, "Special (>$10)", 3000, 540, true, 1500, 270],
  ["WESTERNS", "VG", 500, 300, "Yellow ($3)", 3000, 90, false, 0, 0],
  ["WESTERNS", "VG", 1000, 400, "Green ($4)", 3000, 120, false, 0, 0],
  ["WESTERNS", "VG", 1500, 500, "Blue ($5)", 3000, 150, false, 0, 0],
  ["WESTERNS", "VG", 2000, 600, "Teal ($6)", 3000, 180, false, 0, 0],
  ["WESTERNS", "VG", 2500, 800, "Purple ($8)", 3000, 240, true, 1000, 80],
  ["WESTERNS", "VG", 3000, 1000, "Pink ($10)", 3000, 300, true, 1000, 100],
  ["WESTERNS", "VG", 4000, 1200, "Special (>$10)", 3000, 360, true, 1000, 120],
  ["WESTERNS", "VG", 5000, 1600, "Special (>$10)", 3000, 480, true, 1000, 160],
  ["WESTERNS", "G", 500, 200, "Orange ($2)", 2500, 50, false, 0, 0],
  ["WESTERNS", "G", 1000, 300, "Yellow ($3)", 2500, 75, false, 0, 0],
  ["WESTERNS", "G", 1500, 400, "Green ($4)", 2500, 100, false, 0, 0],
  ["WESTERNS", "G", 2000, 500, "Blue ($5)", 2500, 125, false, 0, 0],
  ["WESTERNS", "G", 2500, 600, "Teal ($6)", 2500, 150, true, 1000, 60],
  ["WESTERNS", "G", 3000, 800, "Purple ($8)", 2500, 200, true, 1000, 80],
  ["WESTERNS", "G", 4000, 1000, "Pink ($10)", 2500, 250, true, 1000, 100],
  ["WESTERNS", "G", 5000, 1200, "Special (>$10)", 2500, 300, true, 1000, 120],
  ["POPULAR_FICTION_MYSTERY_SCIFI", "LN", 500, 300, "Yellow ($3)", 2500, 75, false, 0, 0],
  ["POPULAR_FICTION_MYSTERY_SCIFI", "LN", 1000, 400, "Green ($4)", 2500, 100, false, 0, 0],
  ["POPULAR_FICTION_MYSTERY_SCIFI", "LN", 1500, 500, "Blue ($5)", 2500, 125, false, 0, 0],
  ["POPULAR_FICTION_MYSTERY_SCIFI", "LN", 2000, 600, "Teal ($6)", 2500, 150, false, 0, 0],
  ["POPULAR_FICTION_MYSTERY_SCIFI", "LN", 2500, 800, "Purple ($8)", 2500, 200, true, 1500, 120],
  ["POPULAR_FICTION_MYSTERY_SCIFI", "LN", 3000, 1000, "Pink ($10)", 2500, 250, true, 1500, 150],
  ["POPULAR_FICTION_MYSTERY_SCIFI", "LN", 4000, 1200, "Special (>$10)", 2500, 300, true, 1500, 180],
  ["POPULAR_FICTION_MYSTERY_SCIFI", "LN", 5000, 1500, "Special (>$10)", 2500, 375, true, 1500, 225],
  ["POPULAR_FICTION_MYSTERY_SCIFI", "VG", 500, 300, "Yellow ($3)", 2500, 75, false, 0, 0],
  ["POPULAR_FICTION_MYSTERY_SCIFI", "VG", 1000, 400, "Green ($4)", 2500, 100, false, 0, 0],
  ["POPULAR_FICTION_MYSTERY_SCIFI", "VG", 1500, 500, "Blue ($5)", 2500, 125, false, 0, 0],
  ["POPULAR_FICTION_MYSTERY_SCIFI", "VG", 2000, 500, "Blue ($5)", 2500, 125, false, 0, 0],
  ["POPULAR_FICTION_MYSTERY_SCIFI", "VG", 2500, 600, "Teal ($6)", 2500, 150, true, 1000, 60],
  ["POPULAR_FICTION_MYSTERY_SCIFI", "VG", 3000, 800, "Purple ($8)", 2500, 200, true, 1000, 80],
  ["POPULAR_FICTION_MYSTERY_SCIFI", "VG", 4000, 1000, "Pink ($10)", 2500, 250, true, 1000, 100],
  ["POPULAR_FICTION_MYSTERY_SCIFI", "VG", 5000, 1200, "Special (>$10)", 2500, 300, true, 1000, 120],
  ["POPULAR_FICTION_MYSTERY_SCIFI", "G", 500, 200, "Orange ($2)", 2500, 50, false, 0, 0],
  ["POPULAR_FICTION_MYSTERY_SCIFI", "G", 1000, 300, "Yellow ($3)", 2500, 75, false, 0, 0],
  ["POPULAR_FICTION_MYSTERY_SCIFI", "G", 1500, 400, "Green ($4)", 2500, 100, false, 0, 0],
  ["POPULAR_FICTION_MYSTERY_SCIFI", "G", 2000, 400, "Green ($4)", 2500, 100, false, 0, 0],
  ["POPULAR_FICTION_MYSTERY_SCIFI", "G", 2500, 500, "Blue ($5)", 2500, 125, true, 1000, 50],
  ["POPULAR_FICTION_MYSTERY_SCIFI", "G", 3000, 600, "Teal ($6)", 2500, 150, true, 1000, 60],
  ["POPULAR_FICTION_MYSTERY_SCIFI", "G", 4000, 800, "Purple ($8)", 2500, 200, true, 1000, 80],
  ["POPULAR_FICTION_MYSTERY_SCIFI", "G", 5000, 1000, "Pink ($10)", 2500, 250, true, 1000, 100],
  ["CLASSICS_LITERARY", "LN", 500, 300, "Yellow ($3)", 2500, 75, false, 0, 0],
  ["CLASSICS_LITERARY", "LN", 1000, 400, "Green ($4)", 2500, 100, false, 0, 0],
  ["CLASSICS_LITERARY", "LN", 1500, 500, "Blue ($5)", 2500, 125, false, 0, 0],
  ["CLASSICS_LITERARY", "LN", 2000, 500, "Blue ($5)", 2500, 125, false, 0, 0],
  ["CLASSICS_LITERARY", "LN", 2500, 600, "Teal ($6)", 2500, 150, true, 1500, 90],
  ["CLASSICS_LITERARY", "LN", 3000, 800, "Purple ($8)", 2500, 200, true, 1500, 120],
  ["CLASSICS_LITERARY", "LN", 4000, 1000, "Pink ($10)", 2500, 250, true, 1500, 150],
  ["CLASSICS_LITERARY", "LN", 5000, 1200, "Special (>$10)", 2500, 300, true, 1500, 180],
  ["CLASSICS_LITERARY", "VG", 500, 300, "Yellow ($3)", 2500, 75, false, 0, 0],
  ["CLASSICS_LITERARY", "VG", 1000, 400, "Green ($4)", 2500, 100, false, 0, 0],
  ["CLASSICS_LITERARY", "VG", 1500, 400, "Green ($4)", 2500, 100, false, 0, 0],
  ["CLASSICS_LITERARY", "VG", 2000, 500, "Blue ($5)", 2500, 125, false, 0, 0],
  ["CLASSICS_LITERARY", "VG", 2500, 500, "Blue ($5)", 2500, 125, true, 1000, 50],
  ["CLASSICS_LITERARY", "VG", 3000, 600, "Teal ($6)", 2500, 150, true, 1000, 60],
  ["CLASSICS_LITERARY", "VG", 4000, 800, "Purple ($8)", 2500, 200, true, 1000, 80],
  ["CLASSICS_LITERARY", "VG", 5000, 1000, "Pink ($10)", 2500, 250, true, 1000, 100],
  ["CLASSICS_LITERARY", "G", 500, 200, "Orange ($2)", 2500, 50, false, 0, 0],
  ["CLASSICS_LITERARY", "G", 1000, 300, "Yellow ($3)", 2500, 75, false, 0, 0],
  ["CLASSICS_LITERARY", "G", 1500, 300, "Yellow ($3)", 2500, 75, false, 0, 0],
  ["CLASSICS_LITERARY", "G", 2000, 400, "Green ($4)", 2500, 100, false, 0, 0],
  ["CLASSICS_LITERARY", "G", 2500, 400, "Green ($4)", 2500, 100, true, 1000, 40],
  ["CLASSICS_LITERARY", "G", 3000, 500, "Blue ($5)", 2500, 125, true, 1000, 50],
  ["CLASSICS_LITERARY", "G", 4000, 600, "Teal ($6)", 2500, 150, true, 1000, 60],
  ["CLASSICS_LITERARY", "G", 5000, 800, "Purple ($8)", 2500, 200, true, 1000, 80],
  ["KIDS_YA", "LN", 500, 300, "Yellow ($3)", 2500, 75, false, 0, 0],
  ["KIDS_YA", "LN", 1000, 400, "Green ($4)", 2500, 100, false, 0, 0],
  ["KIDS_YA", "LN", 1500, 400, "Green ($4)", 2500, 100, false, 0, 0],
  ["KIDS_YA", "LN", 2000, 500, "Blue ($5)", 2500, 125, false, 0, 0],
  ["KIDS_YA", "LN", 2500, 600, "Teal ($6)", 2500, 150, true, 1500, 90],
  ["KIDS_YA", "LN", 3000, 600, "Teal ($6)", 2500, 150, true, 1500, 90],
  ["KIDS_YA", "LN", 4000, 800, "Purple ($8)", 2500, 200, true, 1500, 120],
  ["KIDS_YA", "LN", 5000, 1000, "Pink ($10)", 2500, 250, true, 1500, 150],
  ["KIDS_YA", "VG", 500, 200, "Orange ($2)", 2500, 50, false, 0, 0],
  ["KIDS_YA", "VG", 1000, 300, "Yellow ($3)", 2500, 75, false, 0, 0],
  ["KIDS_YA", "VG", 1500, 400, "Green ($4)", 2500, 100, false, 0, 0],
  ["KIDS_YA", "VG", 2000, 500, "Blue ($5)", 2500, 125, false, 0, 0],
  ["KIDS_YA", "VG", 2500, 500, "Blue ($5)", 2500, 125, true, 1000, 50],
  ["KIDS_YA", "VG", 3000, 600, "Teal ($6)", 2500, 150, true, 1000, 60],
  ["KIDS_YA", "VG", 4000, 600, "Teal ($6)", 2500, 150, true, 1000, 60],
  ["KIDS_YA", "VG", 5000, 800, "Purple ($8)", 2500, 200, true, 1000, 80],
  ["KIDS_YA", "G", 500, 200, "Orange ($2)", 2500, 50, false, 0, 0],
  ["KIDS_YA", "G", 1000, 300, "Yellow ($3)", 2500, 75, false, 0, 0],
  ["KIDS_YA", "G", 1500, 300, "Yellow ($3)", 2500, 75, false, 0, 0],
  ["KIDS_YA", "G", 2000, 400, "Green ($4)", 2500, 100, false, 0, 0],
  ["KIDS_YA", "G", 2500, 400, "Green ($4)", 2500, 100, true, 1000, 40],
  ["KIDS_YA", "G", 3000, 500, "Blue ($5)", 2500, 125, true, 1000, 50],
  ["KIDS_YA", "G", 4000, 500, "Blue ($5)", 2500, 125, true, 1000, 50],
  ["KIDS_YA", "G", 5000, 600, "Teal ($6)", 2500, 150, true, 1000, 60],
];

const INDEX = new Map<string, MatrixQuote>();
for (const [category, grade, band, shelfCents, stickerLabel, creditRateBps, creditCents, cashEligible, cashRateBps, cashCents] of ROWS) {
  INDEX.set(`${category}|${grade}|${band}`, { shelfCents, stickerLabel, creditRateBps, creditCents, cashEligible, cashRateBps, cashCents });
}

export function matrixQuote(category: string, grade: string, bandCents: number): MatrixQuote | null {
  return INDEX.get(`${category}|${grade}|${bandCents}`) ?? null;
}

export const MATRIX_ROW_COUNT = ROWS.length;

export type DefaultBuybackRule = {
  category: string;
  grade: MatrixGrade;
  listBandCents: number;
  shelfCents: number;
  stickerLabel: string;
  creditRateBps: number;
  creditCents: number;
  cashEligible: boolean;
  cashRateBps: number;
  cashCents: number;
};

export function defaultBuybackRules(): DefaultBuybackRule[] {
  return ROWS.map(([category, grade, listBandCents, shelfCents, stickerLabel, creditRateBps, creditCents, cashEligible, cashRateBps, cashCents]) => ({
    category,
    grade,
    listBandCents,
    shelfCents,
    stickerLabel,
    creditRateBps,
    creditCents,
    cashEligible,
    cashRateBps,
    cashCents,
  }));
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
