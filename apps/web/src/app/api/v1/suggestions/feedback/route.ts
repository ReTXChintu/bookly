import { unauthorized } from "@/lib/api";
import { clearHidden, setFeedback } from "@/lib/suggestions";

/** { bookId, kind: "hide" | "more" | null } trains the feed; { clearHidden: true } shows every hidden book again. */
export async function POST(request: Request) {
  const denied = await unauthorized();
  if (denied) return denied;
  const body = (await request.json().catch(() => ({}))) as { bookId?: unknown; kind?: unknown; clearHidden?: unknown };
  if (body.clearHidden === true) {
    clearHidden();
    return Response.json({ ok: true });
  }
  if (typeof body.bookId !== "string" || !body.bookId) return Response.json({ error: "Which book?" }, { status: 400 });
  await setFeedback(body.bookId, body.kind === "hide" || body.kind === "more" ? body.kind : undefined);
  return Response.json({ ok: true });
}
