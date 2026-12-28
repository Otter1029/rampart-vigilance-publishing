// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { seedIfEmpty } from "../src/lib/seed";
import { sqlOnePrivileged } from "../src/lib/db";

await Promise.all([seedIfEmpty(), seedIfEmpty(), seedIfEmpty()]);
const row = await sqlOnePrivileged<{ n: string }>(
  `select count(*)::text as n
     from catalog_items c
     join stores s on s.id = c.store_id
    where s.slug = 'the-printed-page-ingram' and c.sku = 'COF-DRIP-12'`,
);
if (row?.n !== "1") {
  console.error("COF-DRIP-12 count", row?.n ?? "missing");
  process.exit(2);
}
console.log("cold-start-ok");
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
