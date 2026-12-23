// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { assertWritable, canApprove } from "@/lib/auth";
import { CHANNEL_LABELS, isChannelKind } from "@/lib/channel-kinds";
import { listChannels, upsertChannel } from "@/lib/channels";
import { json, readJson, text } from "@/lib/http";
import { requireStaff } from "@/lib/staff";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const session = await requireStaff(request);
  if (session instanceof Response) return session;
  const channels = await listChannels(session.store.id, false);
  return json({ channels, labels: CHANNEL_LABELS, canEdit: canApprove(session.role) });
}

export async function PUT(request: Request) {
  const session = await requireStaff(request);
  if (session instanceof Response) return session;
  const blocked = assertWritable(session);
  if (blocked) return blocked;
  if (!canApprove(session.role)) return json({ error: "Only an owner or manager can change website and social links." }, 403);
  const body = await readJson(request);
  const kind = text(body.kind).toUpperCase();
  if (!isChannelKind(kind)) return json({ error: "Choose a supported channel." }, 400);
  const url = text(body.url);
  if (!url && kind === "INSTAGRAM") {
    return json({ ok: true, skipped: true });
  }
  try {
    const channel = await upsertChannel({
      storeId: session.store.id,
      kind,
      label: text(body.label) || CHANNEL_LABELS[kind],
      url,
      isPublic: body.is_public === true,
      isEnabled: body.is_enabled !== false,
      sortOrder: typeof body.sort_order === "number" ? body.sort_order : 10,
    });
    return json({ channel });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Could not save that link." }, 400);
  }
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
