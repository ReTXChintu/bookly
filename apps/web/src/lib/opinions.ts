import { db } from "./db";
import { findOnApple } from "./sources/apple-books";
import { getWorkReaders } from "./sources/open-library";
import { findReception, type Reception } from "./sources/wikipedia";
import type { Book } from "./types";

/**
 * What other people think of a book, gathered from free sources that need no
 * key or account: reader ratings and written reviews from Apple Books, the
 * critics' reception from Wikipedia, and how Open Library's readers rated and
 * shelved it. Fetched once per book and kept for a week.
 */
export type SourceRating = {
  source: "google" | "openlibrary" | "apple";
  name: string;
  average: number;
  count: number;
  url?: string;
  /** How many ratings of 1, 2, 3, 4 and 5 stars, when the source gives them. */
  stars?: number[];
};

export type ReaderReview = {
  source: "apple";
  sourceName: string;
  author: string;
  title?: string;
  text: string;
  rating?: number;
  date?: string;
};

export type Opinions = {
  ratings: SourceRating[];
  /** Open Library readers who want to read it, are reading it, and have read it. */
  readers?: { wantToRead: number; reading: number; read: number };
  reception?: Reception;
  reviews: ReaderReview[];
  /** Where the reviews can be read in full. */
  reviewsUrl?: string;
  fetchedAt: string;
};

const KEEP_MS = 7 * 86_400_000;
const pending = new Map<string, Promise<Opinions>>();

export function cachedOpinions(bookId: string): Opinions | undefined {
  const row = db().prepare("SELECT body FROM opinions WHERE book_id = ?").get(bookId) as { body: string } | undefined;
  return row ? (JSON.parse(row.body) as Opinions) : undefined;
}

async function gather(book: Book): Promise<Opinions> {
  const [apple, reception, readers] = await Promise.all([
    findOnApple(book).catch(() => undefined),
    findReception(book).catch(() => undefined),
    book.openLibraryKey ? getWorkReaders(book.openLibraryKey).catch(() => undefined) : undefined,
  ]);

  const ratings: SourceRating[] = [];
  if (apple?.average && apple.count) ratings.push({ source: "apple", name: "Apple Books", average: apple.average, count: apple.count, url: apple.url });
  const google = book.ratings.google;
  if (google?.count) {
    ratings.push({
      source: "google",
      name: "Google Books",
      average: google.average,
      count: google.count,
      url: book.googleId ? `https://books.google.com/books?id=${book.googleId}` : undefined,
    });
  }
  const open = book.ratings.openlibrary;
  if (open?.count) {
    ratings.push({
      source: "openlibrary",
      name: "Open Library",
      average: open.average,
      count: open.count,
      url: book.openLibraryKey ? `https://openlibrary.org/works/${book.openLibraryKey}` : undefined,
      stars: readers?.stars,
    });
  }
  ratings.sort((a, b) => b.count - a.count);

  return {
    ratings,
    readers: readers ? { wantToRead: readers.wantToRead, reading: readers.reading, read: readers.read } : undefined,
    reception,
    reviews: (apple?.reviews ?? []).map(({ author, title, text, rating, date }) => ({ source: "apple", sourceName: "Apple Books", author, title, text, rating, date })),
    reviewsUrl: apple?.url,
    fetchedAt: new Date().toISOString(),
  };
}

/** The book's opinions, from the copy kept here when it is recent enough, otherwise fetched now. */
export async function loadOpinions(book: Book, options: { refresh?: boolean } = {}): Promise<Opinions> {
  const kept = cachedOpinions(book.id);
  if (kept && !options.refresh && Date.now() - Date.parse(kept.fetchedAt) < KEEP_MS) return kept;
  // Two requests for the same book share one round of fetching.
  let running = pending.get(book.id);
  if (!running) {
    running = gather(book)
      .then((fresh) => {
        // If every source failed (no connection), keep what was there before.
        const empty = fresh.ratings.length === 0 && fresh.reviews.length === 0 && !fresh.reception && !fresh.readers;
        if (empty && kept) return kept;
        db()
          .prepare("INSERT INTO opinions (book_id, body, fetched_at) VALUES (?, ?, ?) ON CONFLICT(book_id) DO UPDATE SET body = excluded.body, fetched_at = excluded.fetched_at")
          .run(book.id, JSON.stringify(fresh), fresh.fetchedAt);
        return fresh;
      })
      .finally(() => pending.delete(book.id));
    pending.set(book.id, running);
  }
  return running;
}
