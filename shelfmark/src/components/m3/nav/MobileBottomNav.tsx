// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

export function MobileBottomNav({
  screen,
  inboxCount,
  onOpen,
  onMore,
}: {
  screen: string;
  inboxCount: number;
  onOpen: (screen: "floor" | "trade" | "sell" | "inbox") => void;
  onMore: () => void;
}) {
  return (
    <nav className="mobile-nav" aria-label="Floor navigation">
      <button className={screen === "floor" ? "active" : ""} type="button" onClick={() => onOpen("floor")}>Floor</button>
      <button className={screen === "trade" ? "active" : ""} type="button" onClick={() => onOpen("trade")}>Trade-in</button>
      <button className={screen === "sell" ? "active" : ""} type="button" onClick={() => onOpen("sell")}>Sell & sync</button>
      <button className={screen === "inbox" ? "active" : ""} type="button" onClick={() => onOpen("inbox")}>Inbox{inboxCount ? ` (${inboxCount})` : ""}</button>
      <button type="button" onClick={onMore}>More</button>
    </nav>
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
