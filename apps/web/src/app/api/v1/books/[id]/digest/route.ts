import { bookDetail, unauthorized } from "@/lib/api";
import { loadBook } from "@/lib/books";
import { digestErrorMessage, generateDigest } from "@/lib/digest";

/** Writes (or rewrites) the review digest. Takes about a minute. */
export async function POST(_request: Request, ctx: RouteContext<"/api/v1/books/[id]/digest">) {
  const denied = await unauthorized();
  if (denied) return denied;
  const { id } = await ctx.params;
  const book = await loadBook(id);
  if (!book) return Response.json({ error: "Book not found." }, { status: 404 });
  try {
    await generateDigest(book);
  } catch (error) {
    return Response.json({ error: digestErrorMessage(error) }, { status: 502 });
  }
  return Response.json(bookDetail(book));
}
