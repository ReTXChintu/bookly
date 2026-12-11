import { createHash } from "node:crypto";
import { db, getSetting } from "./db";
import { findOnApple } from "./sources/apple-books";
import { findOnHardcover } from "./sources/hardcover";
import { findOnNyt, type NytBestseller } from "./sources/nyt";
import { getWorkReaders } from "./sources/open-library";
import { findOnReddit, type RedditThread } from "./sources/reddit";
import { findReception, type Reception } from "./sources/wikipedia";
import type { Book } from "./types";

/**
 * What other people think of a book, gathered from free sources: reader ratings
 * and written reviews from Apple Books, the critics' reception from Wikipedia,
 * and how Open Library's readers rated and shelved it, which need no key; and,
 * when their keys are set in Admin, Hardcover's rating and reader reviews, the
 * New York Times's reviews and best-seller history, and Reddit threads about the
 * book. Fetched once per book and kept for a week.
 */
export type SourceRating = {
  source: "google" | "openlibrary" | "apple" | "hardcover";
  name: string;
  average: number;
  count: number;
  url?: string;
  /** How many ratings of 1, 2, 3, 4 and 5 stars, when the source gives them. */
  stars?: number[];
};

export type ReaderReview = {
  source: "apple" | "hardcover";
  sourceName: string;
  author: string;
  title?: string;
  text: string;
  rating?: number;
  date?: string;
  /** The reviewer marked it as giving away the story: shown only on request. */
  spoiler?: boolean;
};

/** A review in the press: the New York Times's. */
export type CriticReview = {
  source: "nyt";
  sourceName: string;
  headline: string;
  byline?: string;
  date?: string;
  summary?: string;
  url: string;
};

/** A Reddit thread about the book, with a couple of its top comments. */
export type Discussion = RedditThread & { source: "reddit" };

export type Opinions = {
  ratings: SourceRating[];
  /** Open Library readers who want to read it, are reading it, and have read it. */
  readers?: { wantToRead: number; reading: number; read: number };
  reception?: Reception;
  reviews: ReaderReview[];
  /** Where Apple's reviews can be read in full (kept for phone apps from before Hardcover). */
  reviewsUrl?: string;
  /** Where the reader reviews can be read in full, one link a source. */
  reviewLinks?: { name: string; url: string }[];
  /** Reviews in the press, newest first. Absent in copies kept before the press was added. */
  critics?: CriticReview[];
  /** The book's run on the New York Times best-seller lists. */
  bestseller?: NytBestseller;
  /** Reddit threads about the book, the most talked-about first. */
  discussions?: Discussion[];
  /** Which keys were set when this was gathered, so changing one in Admin refetches. */
  keys?: string;
  fetchedAt: string;
};

const KEEP_MS = 7 * 86_400_000;
const pending = new Map<string, Promise<Opinions>>();

type Keys = { nyt?: string; hardcover?: string; redditId?: string; redditSecret?: string };

function currentKeys(): Keys {
  return {
    nyt: getSetting("nyt_api_key"),
    hardcover: getSetting("hardcover_token"),
    redditId: getSetting("reddit_client_id"),
    redditSecret: getSetting("reddit_client_secret"),
  };
}

/** A short fingerprint of the keys in use: empty with none, so copies kept before keys existed still count as current. */
function fingerprint(keys: Keys): string {
  const parts = [keys.nyt, keys.hardcover, keys.redditId && keys.redditSecret ? `${keys.redditId}:${keys.redditSecret}` : undefined];
  if (!parts.some(Boolean)) return "";
  return createHash("sha256").update(parts.map((part) => part ?? "").join("\n")).digest("hex").slice(0, 12);
}

/** A keyed source's answer: what it found (possibly nothing), or that it failed, so the copy kept before can stand in. */
type Outcome<T> = { ok: true; value: T | undefined } | { ok: false };

async function attempt<T>(run: (() => Promise<T | undefined>) | undefined): Promise<Outcome<T>> {
  if (!run) return { ok: true, value: undefined }; // no key: the source is skipped
  try {
    return { ok: true, value: await run() };
  } catch {
    return { ok: false };
  }
}

/** Alternates two lists, so the first reviews shown come from both sources. */
function interleave<T>(a: T[], b: T[]): T[] {
  const mixed: T[] = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (i < a.length) mixed.push(a[i]);
    if (i < b.length) mixed.push(b[i]);
  }
  return mixed;
}

export function cachedOpinions(bookId: string): Opinions | undefined {
  const row = db().prepare("SELECT body FROM opinions WHERE book_id = ?").get(bookId) as { body: string } | undefined;
  return row ? (JSON.parse(row.body) as Opinions) : undefined;
}

/** The opinions as the phone app gets them: without the fingerprint of the keys. */
export function withoutKeys(opinions: Opinions | undefined): Omit<Opinions, "keys"> | undefined {
  if (!opinions) return undefined;
  const copy = { ...opinions };
  delete copy.keys;
  return copy;
}

async function gather(book: Book, kept: Opinions | undefined): Promise<Opinions> {
  const keys = currentKeys();
  const { nyt: nytKey, hardcover: hardcoverToken, redditId, redditSecret } = keys;
  const [apple, reception, readers, hardcoverOutcome, nytOutcome, redditOutcome] = await Promise.all([
    findOnApple(book).catch(() => undefined),
    findReception(book).catch(() => undefined),
    book.openLibraryKey ? getWorkReaders(book.openLibraryKey).catch(() => undefined) : undefined,
    attempt(hardcoverToken ? () => findOnHardcover(book, hardcoverToken) : undefined),
    attempt(nytKey ? () => findOnNyt(book, nytKey) : undefined),
    attempt(redditId && redditSecret ? () => findOnReddit(book, redditId, redditSecret) : undefined),
  ]);

  // A keyed source that failed this time (a timeout, a rate limit) keeps what it gave last time.
  const keptHardcover = kept?.ratings.find((rating) => rating.source === "hardcover");
  const hardcover = hardcoverOutcome.ok ? hardcoverOutcome.value : undefined;
  const hardcoverReviews: ReaderReview[] = hardcoverOutcome.ok
    ? (hardcover?.reviews ?? []).map(({ author, text, rating, date, spoiler }) => ({ source: "hardcover", sourceName: "Hardcover", author, text, rating, date, spoiler }))
    : (kept?.reviews ?? []).filter((review) => review.source === "hardcover");
  const nyt = nytOutcome.ok ? nytOutcome.value : undefined;
  const critics: CriticReview[] = nytOutcome.ok
    ? (nyt?.reviews ?? []).map((review) => ({ source: "nyt", sourceName: "The New York Times", ...review }))
    : (kept?.critics ?? []);
  const bestseller = nytOutcome.ok ? nyt?.bestseller : kept?.bestseller;
  const discussions: Discussion[] = redditOutcome.ok ? (redditOutcome.value ?? []).map((thread) => ({ source: "reddit", ...thread })) : (kept?.discussions ?? []);

  const ratings: SourceRating[] = [];
  if (apple?.average && apple.count) ratings.push({ source: "apple", name: "Apple Books", average: apple.average, count: apple.count, url: apple.url });
  if (hardcover?.average && hardcover.count) {
    ratings.push({ source: "hardcover", name: "Hardcover", average: hardcover.average, count: hardcover.count, url: hardcover.url });
  } else if (!hardcoverOutcome.ok && keptHardcover) {
    ratings.push(keptHardcover);
  }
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

  const appleReviews: ReaderReview[] = (apple?.reviews ?? []).map(({ author, title, text, rating, date }) => ({ source: "apple", sourceName: "Apple Books", author, title, text, rating, date }));
  const reviewLinks: { name: string; url: string }[] = [];
  if (apple?.url && appleReviews.length) reviewLinks.push({ name: "Apple Books", url: apple.url });
  const hardcoverUrl = hardcover?.url ?? kept?.reviewLinks?.find((link) => link.name === "Hardcover")?.url;
  if (hardcoverUrl && hardcoverReviews.length) reviewLinks.push({ name: "Hardcover", url: hardcoverUrl });

  return {
    ratings,
    readers: readers ? { wantToRead: readers.wantToRead, reading: readers.reading, read: readers.read } : undefined,
    reception,
    reviews: interleave(appleReviews, hardcoverReviews),
    reviewsUrl: apple?.url,
    reviewLinks,
    critics,
    bestseller,
    discussions,
    keys: fingerprint(keys),
    fetchedAt: new Date().toISOString(),
  };
}

/** The book's opinions, from the copy kept here when it is recent enough, otherwise fetched now. */
export async function loadOpinions(book: Book, options: { refresh?: boolean } = {}): Promise<Opinions> {
  const kept = cachedOpinions(book.id);
  // A key added, changed or removed in Admin since this copy was made means it is out of date, whatever its age.
  const current = kept && (kept.keys ?? "") === fingerprint(currentKeys()) && Date.now() - Date.parse(kept.fetchedAt) < KEEP_MS;
  if (kept && current && !options.refresh) return kept;
  // Two requests for the same book share one round of fetching.
  let running = pending.get(book.id);
  if (!running) {
    running = gather(book, kept)
      .then((fresh) => {
        // If every source failed (no connection), keep what was there before.
        const empty =
          fresh.ratings.length === 0 && fresh.reviews.length === 0 && !fresh.reception && !fresh.readers && !fresh.critics?.length && !fresh.bestseller && !fresh.discussions?.length;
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
