import { unauthorized } from "@/lib/api";
import { audioStatus } from "@/lib/audio";
import { listShelf } from "@/lib/books";
import { mangaSummary } from "@/lib/manga";
import { bestRating } from "@/lib/ratings";

export async function GET() {
  const denied = await unauthorized();
  if (denied) return denied;
  const books = listShelf().map((book) => {
    const audio = audioStatus(book.id);
    // The highest rating Bookly has for the book, with its source, for the card on the home screen.
    // The manga volume (pages, page reached, direction), so the phone can show it without having opened it there.
    return { ...book, bestRating: bestRating(book), audio: { state: audio.state, tracksReady: audio.tracksReady }, manga: mangaSummary(book.id) };
  });
  return Response.json({ books });
}
