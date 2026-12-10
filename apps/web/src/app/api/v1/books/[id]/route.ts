import { bookDetail, unauthorized } from "@/lib/api";
import { loadBook } from "@/lib/books";
import { loadOpinions } from "@/lib/opinions";

export async function GET(_request: Request, ctx: RouteContext<"/api/v1/books/[id]">) {
  const denied = await unauthorized();
  if (denied) return denied;
  const { id } = await ctx.params;
  const book = await loadBook(id);
  if (!book) return Response.json({ error: "Book not found." }, { status: 404 });
  // Ratings and reviews from the free sources: fetched on the first visit, then kept for a week.
  await loadOpinions(book).catch(() => undefined);
  return Response.json(bookDetail(book));
}
