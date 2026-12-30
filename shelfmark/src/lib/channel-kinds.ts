// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.

export const CHANNEL_KINDS = [
  "WEBSITE",
  "FACEBOOK",
  "INSTAGRAM",
  "TIKTOK",
  "X",
  "THREADS",
  "GOOGLE_BUSINESS",
  "YOUTUBE",
  "BOOKSHOP",
  "GOODREADS",
  "CUSTOM",
] as const;

export type ChannelKind = (typeof CHANNEL_KINDS)[number];

export const CHANNEL_LABELS: Record<ChannelKind, string> = {
  WEBSITE: "Website",
  FACEBOOK: "Facebook",
  INSTAGRAM: "Instagram",
  TIKTOK: "TikTok",
  X: "X",
  THREADS: "Threads",
  GOOGLE_BUSINESS: "Google Business Profile",
  YOUTUBE: "YouTube",
  BOOKSHOP: "Bookshop",
  GOODREADS: "Goodreads",
  CUSTOM: "Custom link",
};

export function isChannelKind(value: string): value is ChannelKind {
  return (CHANNEL_KINDS as readonly string[]).includes(value);
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
