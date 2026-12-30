// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

const roots = ["../src", "../migrations", "../tests", "../public"].map((path) => new URL(path, import.meta.url));
const forbidden = [
  /\bbasil\b/i,
  /\bbooklog\b/i,
  /\bbookmanager\b/i,
  /\bibidie\b/i,
  /\bibid\b/i,
  /\banthology\b/i,
  /\bindiecommerce\b/i,
  /\bbookshop\.org\b/i,
  /\bRVF\b/,
  /Rampart Vigilance Foundation/i,
  /\bParapet\b/i,
  /\bshelfmark\b/i,
];

async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await walk(path)));
    else if (/\.(ts|tsx|js|jsx|css|sql|json|md)$/.test(entry.name)) files.push(path);
  }
  return files;
}

const files = [];
for (const root of roots) files.push(...(await walk(root.pathname)));
const partnerLinkFiles = [
  "partner-links.ts",
  "partner-url.ts",
  "PartnerLinksCard.tsx",
  "m13-polish.test.ts",
  "m13-polish-2.test.ts",
  "PartnerOrderButtons.tsx",
  "search.js",
  "milestone13.test.ts",
  "widgets/config/route.ts",
  "embed/search/route.ts",
];
const hits = [];
for (const file of files) {
  const text = await readFile(file, "utf8");
  for (const pattern of forbidden) {
    if (!pattern.test(text)) continue;
    const allowedPartner = pattern.source === "\\bbookshop\\.org\\b"
      && partnerLinkFiles.some((name) => file.endsWith(name));
    if (!allowedPartner) hits.push(`${file}: ${pattern}`);
  }
}
if (hits.length) {
  console.error("Competitor or excluded-entity names found:");
  for (const hit of hits) console.error(`  ${hit}`);
  process.exit(1);
}
console.log("competitor-name check: clean");
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
