// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

export function KerriCounterCheatSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <article className="cheat-sheet" onClick={(event) => event.stopPropagation()}>
        <div className="toolbar no-print">
          <button className="btn primary" type="button" onClick={() => window.print()}>Print 1-Page Sheet</button>
          <button className="btn" type="button" onClick={onClose}>Close</button>
        </div>
        <h1>The Printed Page — 5-Minute Counter Cheat Sheet (CypressBound)</h1>
        <p>610 Highway 39, Unit B, Ingram, TX 78025 · (830) 367-7853 · info@theprintedpage-ingram.com</p>
        <h2>1. Start of Shift (60 seconds)</h2>
        <ul>
          <li>Open CypressBound in a normal browser tab. Wipe the phone camera lens or pull the barcode scanner trigger once to wake it.</li>
          <li>Tap the Bay pill (example: TEX-01-A) before scanning so every book gets the right shelf automatically.</li>
        </ul>
        <h2>2. Floor Scanning (25–50 books at a time)</h2>
        <ul>
          <li>Barcoded books: Scan the back 978/979 barcode and cover the tiny 5-digit price code on the right. Mass-market paperbacks often have the 978 barcode on the inside front cover.</li>
          <li>No barcode / pre-1970 / torn jacket: Keep the book in the fallback tote. At the counter, tap No Barcode / Vintage, type Title + Author, tap the sticker price, and hit Save & Next Book.</li>
          <li>Spotty Wi-Fi: Keep scanning and watch the Offline · N queued pill. At the counter, tap the pill, then Sync Now, and wait until it says Online · Synced (0).</li>
        </ul>
        <h2>3. Used-Book Trade-Ins & Customer Credit</h2>
        <ul>
          <li>Open Trade-in, scan the stack, and tap condition (Like New, Very Good, Good).</li>
          <li>Store credit is the default. Cash is an owner-approved exception only.</li>
          <li>Tap Customer to look up a shopper. Credit is shown in 3 buckets: Trade-In, Loyalty Reward, Coffee Perk. Redeem stays inside the selected bucket.</li>
        </ul>
        <h2>4. Customer Inbox & Square Sync Safety Rule</h2>
        <ul>
          <li>Check Inbox for Escalated or Hold Request badges, read the summary, and confirm the hold or create the special order.</li>
          <li>Square Safety Rule: Always Preview before syncing to Square. Live Square updates require human approval.</li>
        </ul>
        <p>© 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.</p>
      </article>
    </div>
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
