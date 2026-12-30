// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.

const PO_STATUS_LABEL: Record<string, string> = {
  DRAFT: "Draft",
  PENDING_APPROVAL: "Pending Approval",
  APPROVED: "Approved",
  SUBMITTED: "Submitted",
  ORDERED: "Ordered",
  PARTIALLY_RECEIVED: "Partially Received",
  RECEIVED: "Received",
  BACKORDER_OPEN: "Backorder Open",
  CANCELLED: "Cancelled",
  CANCELED: "Cancelled",
};

export function purchaseOrderStatusLabel(status: string): string {
  const key = status.trim().toUpperCase();
  if (PO_STATUS_LABEL[key]) return PO_STATUS_LABEL[key];
  return key
    .toLowerCase()
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export function specialOrderActions(status: string) {
  const current = status.trim().toUpperCase();
  return {
    addToWholesale: current === "REQUESTED",
    markArrived: current === "REQUESTED" || current === "ORDERED",
    notify: current === "ARRIVED",
    pickedUp: current === "READY_FOR_PICKUP",
    cancel: current !== "PICKED_UP" && current !== "CANCELLED",
  };
}
