// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

export type ChecklistState = {
  floor_scan?: boolean;
  trade_in?: boolean;
  square_preview?: boolean;
  inbox_customer?: boolean;
};

const STEPS: Array<{ key: keyof ChecklistState; title: string; detail: string }> = [
  { key: "floor_scan", title: "Scan 1 shelf bay", detail: "Pick a Bay / Shelf pill, then scan 1 book with the camera or a USB scanner." },
  { key: "trade_in", title: "Quote & print 1 used trade-in", detail: "Scan 1 used book, tap a condition, and review the store-credit payout." },
  { key: "square_preview", title: "Preview Square sync or CSV export", detail: "Open the dry-run preview or download the Square CSV. Nothing writes until you approve." },
  { key: "inbox_customer", title: "Check customer inbox & loyalty drawer", detail: "Open one inquiry, then open Customer to see the 3 credit buckets." },
];

export function FirstShiftChecklistCard({
  checklist,
  onHide,
  onOpenSheet,
}: {
  checklist: ChecklistState;
  onHide: () => void;
  onOpenSheet: () => void;
}) {
  return (
    <section className="card checklist-card">
      <div className="toolbar">
        <strong>First Shift Checklist</strong>
        <button className="btn" type="button" onClick={onOpenSheet}>Counter Cheat Sheet</button>
        <button className="btn" type="button" onClick={onHide}>Hide checklist</button>
      </div>
      <ol>
        {STEPS.map((step) => (
          <li key={step.key}>
            <strong>{checklist[step.key] ? "Done · " : ""}{step.title}</strong>
            <div className="muted">{step.detail}</div>
          </li>
        ))}
      </ol>
    </section>
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
