import { isSignedIn } from "./auth";
import { audioStatus, listTracks, startPoint } from "./audio";
import { getShelfEntry } from "./books";
import { claudeConfigured, getDigest } from "./digest";
import { mangaSummary } from "./manga";
import { cachedOpinions, withoutKeys } from "./opinions";
import { bestRating } from "./ratings";
import { cachedSeriesView } from "./series";
import type { Book } from "./types";

/** For the mobile app's routes: a 401 response when the token is missing or wrong, otherwise nothing. */
export async function unauthorized(): Promise<Response | undefined> {
  return (await isSignedIn()) ? undefined : Response.json({ error: "Sign in first." }, { status: 401 });
}

/** Everything the mobile app shows on a book's screen. */
export function bookDetail(book: Book) {
  const opinions = cachedOpinions(book.id);
  return {
    // bestRating: the highest average among the sources Bookly has, with its source.
    book: { ...book, bestRating: bestRating(book, opinions ?? null) },
    shelf: getShelfEntry(book.id) ?? null,
    digest: getDigest(book.id) ?? null,
    digestAvailable: claudeConfigured(),
    // Ratings, reader reviews and critics' reception; null until they have been fetched once (see loadOpinions).
    opinions: withoutKeys(opinions) ?? null,
    audio: {
      status: audioStatus(book.id),
      tracks: listTracks(book.id).map(({ index, title, seconds, hasText, version }) => ({ index, title, seconds, hasText, version })),
      start: startPoint(book.id) ?? null,
    },
    // The series the book is in, its books in reading order with the owner's shelves; null when it is in none or not looked up yet.
    series: cachedSeriesView(book),
    // The book's manga or comic volume: page count, reading direction, the page the reader is on (from 1); null without one.
    manga: mangaSummary(book.id),
  };
}
