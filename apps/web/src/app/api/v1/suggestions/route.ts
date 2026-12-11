import type { NextRequest } from "next/server";
import { unauthorized } from "@/lib/api";
import { feedbackFor, genreSuggestions, GENRES, getSuggestions, hiddenCount, isGenre } from "@/lib/suggestions";

/**
 * The home feed for the phone app: groups of books suggested from the shelves, or one genre's row
 * with ?genre=<id>. Also the genres it can be narrowed to, how many books are hidden, and what the
 * reader already said about the books shown (so the buttons show their state).
 */
export async function GET(request: NextRequest) {
  const denied = await unauthorized();
  if (denied) return denied;
  const genre = request.nextUrl.searchParams.get("genre");
  const suggestions = isGenre(genre) ? await genreSuggestions(genre) : await getSuggestions();
  const ids = suggestions.groups.flatMap((group) => group.books.map((book) => book.id));
  return Response.json({
    ...suggestions,
    genre: isGenre(genre) ? genre : null,
    genres: GENRES.map(({ id, label }) => ({ id, label })),
    hidden: hiddenCount(),
    feedback: feedbackFor(ids),
  });
}
