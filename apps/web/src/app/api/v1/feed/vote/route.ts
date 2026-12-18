import { unauthorized } from "@/lib/api";
import { becauseYouLiked, vote } from "@/lib/feed";

/**
 * { bookId, vote: "up" | "down" | null }: thumbs up (more like this), thumbs down (not for me: the
 * book is hidden), or null to take the vote back (Undo). With `cursor` (the feed's latest) and
 * `picks: true`, a thumbs up also answers with up to three `picks` like the book, for the
 * "Because you liked" strip.
 */
export async function POST(request: Request) {
  const denied = await unauthorized();
  if (denied) return denied;
  const body = (await request.json().catch(() => ({}))) as { bookId?: unknown; vote?: unknown; cursor?: unknown; picks?: unknown };
  if (typeof body.bookId !== "string" || !body.bookId) return Response.json({ error: "Which book?" }, { status: 400 });
  if (body.vote !== "up" && body.vote !== "down" && body.vote !== null) {
    return Response.json({ error: "Send vote as \"up\", \"down\" or null." }, { status: 400 });
  }
  vote(body.bookId, body.vote);
  if (body.vote === "up" && body.picks === true) {
    const picks = becauseYouLiked(body.bookId, typeof body.cursor === "string" ? body.cursor : undefined);
    return Response.json({ ok: true, picks });
  }
  return Response.json({ ok: true });
}
