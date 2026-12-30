// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.

const CODE128_B: Record<string, string> = {
  " ": "11011001100", "!": "11001101100", "\"": "11001100110", "#": "10010011000", "$": "10010001100",
  "%": "10001001100", "&": "10011001000", "'": "10011000100", "(": "10001100100", ")": "11001001000",
  "*": "11001000100", "+": "11000100100", ",": "10110011100", "-": "10011011100", ".": "10011001110",
  "/": "10111001100", "0": "10011101100", "1": "10011100110", "2": "11001110010", "3": "11001011100",
  "4": "11001001110", "5": "11011100100", "6": "11001110100", "7": "11101101110", "8": "11101001100",
  "9": "11100101100", ":": "11100100110", ";": "11101100100", "<": "11100110100", "=": "11100110010",
  ">": "11011011000", "?": "11011000110", "@": "11000110110", A: "10100011000", B: "10001011000",
  C: "10001000110", D: "10110001000", E: "10001101000", F: "10001100010", G: "11010001000",
  H: "11000101000", I: "11000100010", J: "10110111000", K: "10110001110", L: "10001101110",
  M: "10111011000", N: "10111000110", O: "10001110110", P: "11101110110", Q: "11010001110",
  R: "11000101110", S: "11011101000", T: "11011100010", U: "11011101110", V: "11101011000",
  W: "11101000110", X: "11100010110", Y: "11101101000", Z: "11101100010",
};

const START_B = "11010010000";
const STOP = "1100011101011";

function code128Values(text: string): number[] {
  return [...text].map((char) => {
    const code = char.charCodeAt(0);
    if (code < 32 || code > 90) return 0;
    return code - 32;
  });
}

export function code128Pattern(value: string): string {
  const text = value.replace(/[^\x20-\x5A]/g, "").slice(0, 32) || "0";
  const values = code128Values(text);
  let checksum = 104;
  values.forEach((code, index) => {
    checksum += code * (index + 1);
  });
  const checkChar = String.fromCharCode((checksum % 103) + 32);
  const body = [...text].map((char) => CODE128_B[char] || CODE128_B["0"]).join("");
  return `${START_B}${body}${CODE128_B[checkChar] || CODE128_B["0"]}${STOP}`;
}

export function barcodeSvg(value: string, width = 220, height = 48): string {
  const pattern = code128Pattern(value);
  const bar = width / pattern.length;
  const rects = [...pattern].map((bit, index) => (
    bit === "1" ? `<rect x="${(index * bar).toFixed(2)}" y="0" width="${bar.toFixed(2)}" height="${height}" fill="#18221D"/>` : ""
  )).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${escapeHtml(value)}">${rects}</svg>`;
}

export type LabelItem = {
  sku: string;
  isbn_13: string | null;
  title: string;
  condition_grade: string | null;
  shelf_bin: string | null;
  retail_price_cents: number | null;
};

export function labelSheetHtml(items: LabelItem[], mode: "avery5160" | "thermal"): string {
  const labels = items.map((item) => {
    const code = item.isbn_13 || item.sku;
    const price = item.retail_price_cents == null ? "" : `$${(item.retail_price_cents / 100).toFixed(2)}`;
    return `<article class="label">
      <div class="bars">${barcodeSvg(code, mode === "thermal" ? 180 : 200, mode === "thermal" ? 36 : 32)}</div>
      <strong>${escapeHtml(item.title).slice(0, 42)}</strong>
      <span>${escapeHtml(code)} · ${escapeHtml(item.condition_grade || "NEW")} · ${escapeHtml(item.shelf_bin || "UNSHELVED")}</span>
      <span>${escapeHtml(price)}</span>
    </article>`;
  }).join("");
  const page = mode === "thermal"
    ? "@page { size: 2in 1in; margin: 0.06in; } .sheet { display: block; } .label { width: 1.88in; height: 0.88in; }"
    : "@page { size: letter; margin: 0.5in 0.19in; } .sheet { display: grid; grid-template-columns: repeat(3, 2.625in); grid-auto-rows: 1in; column-gap: 0.12in; } .label { width: 2.625in; height: 1in; }";
  return `<!doctype html><html><head><meta charset="utf-8"><title>CypressBound barcode labels</title>
    <style>
      ${page}
      body { margin: 0; font-family: Georgia, serif; color: #18221D; }
      .label { box-sizing: border-box; padding: 0.04in 0.06in; overflow: hidden; page-break-inside: avoid; }
      .label strong, .label span { display: block; font-size: 8px; line-height: 1.15; }
      .bars svg { width: 100%; height: auto; }
    </style></head><body><section class="sheet">${labels}</section></body></html>`;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char] || char));
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
