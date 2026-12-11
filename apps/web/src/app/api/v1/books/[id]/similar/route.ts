import { unauthorized } from "@/lib/api";
import { loadBook } from "@/lib/books";
import { similarBooks } from "@/lib/suggestions";

/** "Similar books" for the phone's book screen, loaded after the rest of the page. */
export async function GET(_request: Request, ctx: RouteContext<"/api/v1/books/[id]/similar">) {
  const denied = await unauthorized();
  if (denied) return denied;
  const { id } = await ctx.params;
  const book = await loadBook(id);
  if (!book) return Response.json({ error: "Book not found." }, { status: 404 });
  return Response.json({ books: await similarBooks(book).catch(() => []) });
}
