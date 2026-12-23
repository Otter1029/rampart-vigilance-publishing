// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { sql, sqlOne } from "@/lib/db";
import { requireCustomer } from "@/lib/customer-auth";
import { avatarRoot, storeAvatar } from "@/lib/avatar";

export const dynamic = "force-dynamic";

const imageHeaders = {
  "cache-control": "private, no-store",
  "content-security-policy": "default-src 'none'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
};

export async function POST(request: Request) {
  const claims = await requireCustomer(request);
  if (claims instanceof Response) return claims;
  const form = await request.formData().catch(() => null);
  const file = form?.get("photo");
  if (!(file instanceof File)) return Response.json({ error: "Choose a photo to upload." }, { status: 400 });
  const bytes = Buffer.from(await file.arrayBuffer());
  try {
    const stored = await storeAvatar(bytes);
    await sql(
      `update customer_accounts set avatar_key = $3, avatar_content_type = $4, updated_at = now() where store_id = $1 and id = $2`,
      [claims.store_id, claims.sub, stored.key, stored.contentType],
    );
    return Response.json({ ok: true, avatar_key: stored.key });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Could not save that photo." }, { status: 400 });
  }
}

export async function GET(request: Request) {
  const claims = await requireCustomer(request);
  if (claims instanceof Response) return claims;
  const account = await sqlOne<{ avatar_key: string | null; avatar_content_type: string | null }>(
    `select avatar_key, avatar_content_type from customer_accounts where store_id = $1 and id = $2`,
    [claims.store_id, claims.sub],
  );
  if (!account?.avatar_key || account.avatar_key.includes("..") || account.avatar_key.includes("/")) {
    return new Response("Not found", { status: 404, headers: imageHeaders });
  }
  const bytes = await readFile(path.join(avatarRoot(), account.avatar_key)).catch(() => null);
  if (!bytes) return new Response("Not found", { status: 404, headers: imageHeaders });
  return new Response(bytes, { status: 200, headers: { ...imageHeaders, "content-type": account.avatar_content_type || "image/jpeg" } });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
