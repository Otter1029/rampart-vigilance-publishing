// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.

export type EmbedKind = "search" | "fundraiser" | "portal";

export function embedSnippet(origin: string, storeSlug: string, publicKey: string, kind: EmbedKind): string {
  const file = kind === "search" ? "search.js" : kind === "fundraiser" ? "fundraiser.js" : "portal.js";
  const target = `cypressbound-${kind}`;
  return `<div id="${target}"></div>\n<script async src="${origin}/widget/v1/${file}" data-store-slug="${storeSlug}" data-public-key="${publicKey}" data-target="${target}"></script>`;
}

export function platformHint(platform: "wix" | "squarespace" | "wordpress" | "html"): string {
  if (platform === "wix") return "In Wix, add an Embed HTML block and paste the snippet. Keep the storefront origin on the owner allowlist.";
  if (platform === "squarespace") return "In Squarespace, add a Code Block and paste the snippet.";
  if (platform === "wordpress") return "In WordPress, paste the snippet into a Custom HTML block.";
  return "Paste the snippet into any HTML page on an allowlisted https origin.";
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
