// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { readFile } from "node:fs/promises";

const config = await readFile(new URL("../next.config.ts", import.meta.url), "utf8");
const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
const start = String(pkg.scripts?.start ?? "");

if (!/devIndicators:\s*false/.test(config)) {
  console.error("next.config.ts must set devIndicators: false so the live app hides the Next.js developer badge.");
  process.exit(1);
}
if (!/\bnext start\b/.test(start) || /\bnext dev\b/.test(start)) {
  console.error("package.json start script must run the production server with next start.");
  process.exit(1);
}
console.log("devIndicators check: off, production start");
