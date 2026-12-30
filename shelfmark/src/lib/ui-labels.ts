// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
export const INQUIRY_STATUS: Record<string, string> = {
  NEW: "New",
  OPEN: "Open",
  WAITING_CUSTOMER: "Waiting on customer",
  ESCALATED: "Escalated",
  RESOLVED: "Resolved",
  SPAM: "Spam",
};

export const INQUIRY_CHANNEL: Record<string, string> = {
  WEB_FORM: "Web form",
  CHATBOT: "Web chat",
  EMAIL: "Email",
  PHONE: "Phone",
  IN_STORE: "In store",
};

export const INQUIRY_CATEGORY: Record<string, string> = {
  GENERAL: "General",
  STOCK_LOOKUP: "Stock lookup",
  SPECIAL_ORDER: "Special order",
  USED_WISH_LIST: "Used wish list",
  TRADE_IN: "Trade-in",
  REFUND_EXCEPTION: "Refund exception",
  BULK_ESTATE: "Bulk estate",
  AUTHOR_EVENT: "Author event",
  FUNDRAISER: "Fundraiser",
  LOYALTY_CREDIT: "Loyalty credit",
  OTHER: "Other",
};

export const CREDIT_BUCKET: Record<string, string> = {
  TRADE_IN: "Trade-in credit",
  LOYALTY_REWARD: "Loyalty reward",
  COFFEE_PERK: "Coffee perk",
};

export const CREDIT_ENTRY: Record<string, string> = {
  TRADE_IN_CREDIT: "Trade-in payout",
  LOYALTY_REWARD: "Loyalty reward",
  FUNDRAISER_PERK: "Fundraiser perk",
  REDEMPTION: "Counter redemption",
  EXPIRY: "Expired",
  ADJUSTMENT: "Adjustment",
  REVERSAL: "Reversal",
  OPENING_BALANCE: "Opening balance",
};

export function money(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return "—";
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
