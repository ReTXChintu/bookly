import { cachedOpinions, type Opinions } from "./opinions";
import type { Book } from "./types";

/**
 * The one rating shown on a book's card: the highest average among the sources Bookly already
 * has for the book (the catalogue's own ratings, and the Apple Books, Hardcover, Google Books and
 * Open Library ratings kept with its opinions). Nothing is fetched just for this.
 */
export type BestRating = {
  average: number;
  count: number;
  source: "apple" | "google" | "openlibrary" | "hardcover";
  name: string;
  /** Fewer than 10 ratings: shown with a "few ratings" hint. */
  few: boolean;
};

export const RATING_SOURCE_NAMES: Record<BestRating["source"], string> = {
  apple: "Apple Books",
  google: "Google Books",
  openlibrary: "Open Library",
  hardcover: "Hardcover",
};

const FEW = 10;

/**
 * `opinions` can be passed when the caller already has them; otherwise the copy kept for the book
 * is read (one indexed lookup, no network).
 */
export function bestRating(book: Pick<Book, "id" | "ratings">, opinions?: Pick<Opinions, "ratings"> | null): BestRating | null {
  const found = new Map<BestRating["source"], { average: number; count: number }>();
  const offer = (source: BestRating["source"], average: number | undefined, count: number | undefined) => {
    if (!average || !count || average <= 0 || count <= 0) return;
    const kept = found.get(source);
    // The same source twice (the catalogue's copy and the opinions'): the one counting more ratings is the newer.
    if (!kept || count > kept.count) found.set(source, { average, count });
  };
  offer("google", book.ratings.google?.average, book.ratings.google?.count);
  offer("openlibrary", book.ratings.openlibrary?.average, book.ratings.openlibrary?.count);
  const kept = opinions === undefined ? cachedOpinions(book.id) : opinions;
  for (const rating of kept?.ratings ?? []) offer(rating.source, rating.average, rating.count);

  let best: BestRating | null = null;
  for (const [source, { average, count }] of found) {
    if (!best || average > best.average || (average === best.average && count > best.count)) {
      best = { average, count, source, name: RATING_SOURCE_NAMES[source], few: count < FEW };
    }
  }
  return best;
}
