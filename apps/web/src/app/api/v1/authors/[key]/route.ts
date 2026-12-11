import { unauthorized } from "@/lib/api";
import { loadAuthor, resolveAuthorKey, viewAuthor } from "@/lib/authors";

/**
 * An author's page for the phone. `key` is an Open Library author key (OL79034A) or an author's
 * name as a book gives it; with a name, `?book=<id>` says which book it came from, to pick the right
 * author of that name. `?sort=rating` puts the highest rated books first instead of the most read.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/v1/authors/[key]">) {
  const denied = await unauthorized();
  if (denied) return denied;
  const { key: raw } = await ctx.params;
  const url = new URL(request.url);
  const key = await resolveAuthorKey(decodeURIComponent(raw), url.searchParams.get("book") ?? undefined);
  if (!key) return Response.json({ error: "Open Library has no author by that name." }, { status: 404 });
  try {
    const page = await loadAuthor(key);
    if (!page) return Response.json({ error: "Author not found." }, { status: 404 });
    return Response.json({ author: viewAuthor(page, url.searchParams.get("sort") === "rating" ? "rating" : "readers") });
  } catch {
    return Response.json({ error: "Open Library did not respond. Try again in a moment." }, { status: 502 });
  }
}
