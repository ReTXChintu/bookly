import { unauthorized } from "@/lib/api";
import { saveListening } from "@/lib/audio";

/** Saves where playback is. Used by the web player and the mobile app. */
export async function PUT(request: Request, ctx: RouteContext<"/api/v1/books/[id]/listening">) {
  const denied = await unauthorized();
  if (denied) return denied;
  const { id } = await ctx.params;
  const body = (await request.json().catch(() => ({}))) as { track?: unknown; position?: unknown };
  if (typeof body.track !== "number" || typeof body.position !== "number" || !Number.isFinite(body.position)) {
    return Response.json({ error: "Send a track number and a position in seconds." }, { status: 400 });
  }
  try {
    saveListening(id, body.track, body.position);
  } catch {
    return Response.json({ error: "Book not found." }, { status: 404 });
  }
  return Response.json({ ok: true });
}
