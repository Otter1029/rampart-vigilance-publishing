# CypressBound companion

© 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.

This folder wraps the CypressBound web app as an iOS and Android companion.

- App ID: `com.cypressbound.app`
- Bundle name: CypressBound
- In-person book sales stay in the companion.
- Plan upgrades stay on the web at cypressbound.com. The native shell hides digital subscription purchase buttons.
- Account deletion is available at `/account-deletion` and from Store settings.

## Setup

```bash
cd mobile
npm install
npx cap add ios
npx cap add android
npx cap sync
```

Set `CYPRESSBOUND_APP_URL` to the hosted CypressBound address before syncing. Do not submit to the Apple or Google stores from this repository.

## Hardware

The web app detects the Capacitor runtime and uses:

- Tap to Pay through the Stripe Terminal connection token
- Bluetooth ESC/POS receipt printers with a browser print fallback
- Staff PIN quick-switch that never replaces the signed-in store account
