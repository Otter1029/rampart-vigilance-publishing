// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.

export const SUPPORT_AREAS = [
  "Floor Scanning & Offline Queue",
  "Trade-In & Store Credit",
  "Square Sync & Exports",
  "Customer Portal & Holds",
  "Setup, Billing & Accounts",
  "Something Else",
] as const;

export const APP_VERSION = "0.1.0";

export type SupportArea = (typeof SUPPORT_AREAS)[number];

export function suggestedAreaForScreen(screen: string): SupportArea {
  if (screen === "floor") return "Floor Scanning & Offline Queue";
  if (screen === "trade") return "Trade-In & Store Credit";
  if (screen === "sell") return "Square Sync & Exports";
  if (screen === "orders" || screen === "inbox" || screen === "chat" || screen === "newsletter") return "Customer Portal & Holds";
  if (screen === "settings" || screen === "billing" || screen === "embeds" || screen === "share") return "Setup, Billing & Accounts";
  return "Something Else";
}

export function screenLabel(screen: string): string {
  const labels: Record<string, string> = {
    floor: "Floor inventory",
    trade: "Trade-in desk",
    sell: "Sell & sync",
    orders: "Orders & requests",
    inbox: "Inbox",
    fundraiser: "Fundraiser",
    chat: "Storefront chat",
    embeds: "Embeds",
    share: "Share",
    insights: "Insights & Reorder",
    billing: "Plan & Billing",
    settings: "Store settings",
    support: "Support Tickets",
    newsletter: "Newsletter",
  };
  return labels[screen] || "CypressBound";
}
