// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

export type ReceiptView = {
  order_ref: string;
  store_name: string;
  store_address: string;
  created_at: string;
  subtotal_cents: number;
  tax_cents: number;
  total_cents: number;
  cash_tendered_cents: number;
  change_due_cents: number;
  tenders: Array<{ provider: string; amount_cents: number }>;
  lines: Array<{ title: string; sku: string | null; qty: number; unit_price_cents: number; line_total_cents: number }>;
  footer: string;
};

function money(cents: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
}

function tenderLabel(provider: string): string {
  if (provider === "CASH") return "Cash";
  if (provider === "STORE_CREDIT") return "Store credit";
  if (provider === "GIFT_CARD") return "Gift card";
  if (provider === "CLOVER_REST_PAY") return "Clover Terminal";
  if (provider === "SQUARE") return "Square";
  if (provider === "STRIPE_CONNECT") return "Card";
  return "Card terminal";
}

export function printReceiptPage() {
  document.querySelectorAll(".print-receipt-portal").forEach((node) => node.remove());
  const source = document.querySelector(".print-receipt");
  const portal = source ? (source.cloneNode(true) as HTMLElement) : null;
  if (portal) {
    portal.classList.add("print-receipt-portal");
    document.body.appendChild(portal);
  }
  document.body.classList.add("printing-receipt");
  const cleanup = () => {
    document.body.classList.remove("printing-receipt");
    portal?.remove();
  };
  window.addEventListener("afterprint", cleanup, { once: true });
  window.print();
  window.setTimeout(cleanup, 1000);
}

export function ReceiptSheet({ receipt }: { receipt: ReceiptView }) {
  return (
    <article className="print-receipt receipt-sheet">
      <h2>{receipt.store_name}</h2>
      <p>{receipt.store_address}</p>
      <p>Sale {receipt.order_ref}</p>
      <p>{new Date(receipt.created_at).toLocaleString()}</p>
      <ul>
        {receipt.lines.length ? receipt.lines.map((line, index) => (
          <li key={`${line.sku ?? line.title}-${index}`}>{line.qty} × {line.title} · {money(line.line_total_cents)}</li>
        )) : <li>Counter sale · {money(receipt.subtotal_cents)}</li>}
      </ul>
      <p>Subtotal {money(receipt.subtotal_cents)}</p>
      <p>Tax {money(receipt.tax_cents)}</p>
      <p><strong>Total {money(receipt.total_cents)}</strong></p>
      {receipt.tenders.map((tender, index) => (
        <p key={`${tender.provider}-${index}`}>{tenderLabel(tender.provider)} {money(tender.amount_cents)}</p>
      ))}
      {receipt.cash_tendered_cents > 0 ? <p>Cash tendered {money(receipt.cash_tendered_cents)}</p> : null}
      {receipt.change_due_cents > 0 ? <p>Change due {money(receipt.change_due_cents)}</p> : null}
      <p>{receipt.footer}</p>
    </article>
  );
}

export function ReceiptModal({ receipt, onClose }: { receipt: ReceiptView; onClose: () => void }) {
  return (
    <div className="drawer-backdrop receipt-modal" onClick={onClose}>
      <aside className="drawer" onClick={(event) => event.stopPropagation()} aria-label="Receipt">
        <ReceiptSheet receipt={receipt} />
        <div className="toolbar no-print">
          <button className="btn primary" type="button" onClick={() => printReceiptPage()}>Print receipt</button>
          <button className="btn" type="button" onClick={onClose}>Close</button>
        </div>
      </aside>
    </div>
  );
}
