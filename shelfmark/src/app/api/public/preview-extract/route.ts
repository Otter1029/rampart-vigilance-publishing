// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { readJson, text } from "@/lib/http";
import { extractFromPublicWebsite } from "@/lib/preview-extract";
import { PreviewExtractError } from "@/lib/preview-ssrf";
import { clientIp, takePersistedRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!(await takePersistedRateLimit(`preview-extract:${clientIp(request)}`, 12))) {
    return Response.json({ error: "Too many tries. Wait a few minutes and try again." }, { status: 429 });
  }
  const body = await readJson(request);
  const url = text(body.url);
  if (!url) {
    return Response.json({ error: "Paste a bookstore website address." }, { status: 400 });
  }
  try {
    const extracted = await extractFromPublicWebsite(url);
    return Response.json({ ok: true, ...extracted });
  } catch (error) {
    if (error instanceof PreviewExtractError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    return Response.json({ error: "That website could not be read. You can still fill in the preview by hand." }, { status: 400 });
  }
}
