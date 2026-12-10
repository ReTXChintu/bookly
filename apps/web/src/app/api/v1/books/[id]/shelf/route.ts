import { bookDetail, unauthorized } from "@/lib/api";
import { getShelfEntry, loadBook, removeFromShelf, setMyRating, setNotes, setProgress, setStatus } from "@/lib/books";
import type { ShelfStatus } from "@/lib/types";

const STATUSES: ShelfStatus[] = ["want", "reading", "read", "library"];

type Change = { status?: unknown; progress?: unknown; rating?: unknown; notes?: unknown; remove?: unknown };

/** Applies whichever of status, progress (0 to 1), rating (1 to 5, or 0 to clear), notes or remove were sent. */
export async function POST(request: Request, ctx: RouteContext<"/api/v1/books/[id]/shelf">) {
  const denied = await unauthorized();
  if (denied) return denied;
  const { id } = await ctx.params;
  const book = await loadBook(id);
  if (!book) return Response.json({ error: "Book not found." }, { status: 404 });

  const change = (await request.json().catch(() => ({}))) as Change;
  if (change.remove === true) {
    removeFromShelf(id);
    return Response.json(bookDetail(book));
  }
  if (typeof change.status === "string" && STATUSES.includes(change.status as ShelfStatus)) {
    setStatus(id, change.status as ShelfStatus);
  }
  if (getShelfEntry(id)) {
    if (typeof change.progress === "number" && Number.isFinite(change.progress)) setProgress(id, change.progress);
    if (typeof change.rating === "number") setMyRating(id, change.rating >= 1 && change.rating <= 5 ? Math.round(change.rating) : undefined);
    if (typeof change.notes === "string") setNotes(id, change.notes);
  }
  return Response.json(bookDetail(book));
}
