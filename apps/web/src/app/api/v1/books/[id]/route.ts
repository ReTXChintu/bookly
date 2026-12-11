import { bookDetail, unauthorized } from "@/lib/api";
import { loadBook } from "@/lib/books";
import { loadOpinions } from "@/lib/opinions";
import { loadSeries } from "@/lib/series";

export async function GET(_request: Request, ctx: RouteContext<"/api/v1/books/[id]">) {
  const denied = await unauthorized();
  if (denied) return denied;
  const { id } = await ctx.params;
  const book = await loadBook(id);
  if (!book) return Response.json({ error: "Book not found." }, { status: 404 });
  // The series and its books, looked up alongside; a slow first lookup carries on after the answer is sent.
  const series = Promise.race([loadSeries(book).catch(() => null), new Promise((resolve) => setTimeout(resolve, 8000))]);
  // Ratings and reviews from the free sources: fetched on the first visit, then kept for a week.
  await loadOpinions(book).catch(() => undefined);
  await series;
  return Response.json(bookDetail(book));
}
