# CypressBound

© 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.

CypressBound is the multi-tenant inventory, used-book intake, purchasing, and omnichannel export platform for independent bookstores. The flagship tenant is The Printed Page, 610 Highway 39, Unit B, Ingram, TX 78025.

## Run locally

```bash
npm install
npm test
npm run dev
```

The dev server listens on port 43123. Without `DATABASE_URL`, data is stored in local PGlite under `.pglite/`.

## What works without Square credentials

- Floor scan with keyboard-wedge, camera, or typed ISBN/UPC
- Open Library lookup, with Google Books as fallback
- Used-book trade-in batches and store-credit quotes
- Square Item Library CSV (39 columns)
- Amazon, eBay, and AbeBooks listing CSVs for online-eligible stock
- Purchase orders, receiving, returns, and customer request alerts

Connect a Square access token and location ID in Store settings when you are ready for live catalog push. Webhook delivery from Square requires the published app to be public, because Square cannot sign in.

© 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
