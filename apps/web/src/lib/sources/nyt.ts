import type { Book } from "../types";
import { plain } from "./apple-books";

/**
 * The New York Times Books API (developer.nytimes.com), with the owner's free key:
 * the Times's own reviews of a book, and its history on the best-seller lists.
 * Two requests a book; the free key allows 500 a day and 5 a minute.
 * The Times asks apps to credit it ("Data provided by The New York Times") with a link.
 */
const API = "https://api.nytimes.com/svc/books/v3";
const HEADERS = { "User-Agent": "Bookly/0.1 (personal book app)" };

export type NytReview = { headline: string; byline?: string; date?: string; summary?: string; url: string };
export type NytBestseller = { weeks: number; bestRank: number; lists: string[]; firstDate?: string };
export type NytBook = { reviews: NytReview[]; bestseller?: NytBestseller };

export type NytReviewResult = {
  url?: string;
  publication_dt?: string;
  byline?: string;
  book_title?: string;
  book_author?: string;
  summary?: string;
  isbn13?: string[];
};

export type NytHistoryResult = {
  title?: string;
  author?: string;
  isbns?: { isbn10?: string; isbn13?: string }[];
  ranks_history?: { rank?: number; list_name?: string; display_name?: string; bestsellers_date?: string; published_date?: string; weeks_on_list?: number }[];
  reviews?: { book_review_link?: string; sunday_review_link?: string; article_chapter_link?: string; first_chapter_link?: string }[];
};

async function getJson<T>(path: string, params: Record<string, string>, key: string): Promise<T | undefined> {
  const query = new URLSearchParams({ ...params, "api-key": key });
  const response = await fetch(`${API}/${path}?${query}`, { headers: HEADERS, signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error(`The New York Times answered ${response.status}`);
  return (await response.json()) as T;
}

/** "JANET MASLIN" reads better as "Janet Maslin". */
function titleCase(name: string): string {
  if (name !== name.toUpperCase()) return name;
  return name.toLowerCase().replace(/(^|[\s\-'’.])(\p{L})/gu, (_, before: string, letter: string) => before + letter.toUpperCase());
}

const https = (url: string) => url.replace(/^http:\/\//, "https://");

function sameBook(book: Pick<Book, "title" | "authors" | "isbn13">, title?: string, author?: string, isbns: string[] = []): boolean {
  if (book.isbn13 && isbns.includes(book.isbn13)) return true;
  const last = book.authors[0] ? (plain(book.authors[0]).split(" ").pop() ?? "") : "";
  return plain(title ?? "") === plain(book.title) && (!last || plain(author ?? "").includes(last));
}

/** The reviews of this book, newest first, and its best-seller history, from the two answers. */
export function fromNyt(book: Pick<Book, "title" | "authors" | "isbn13">, reviews: NytReviewResult[], history: NytHistoryResult[]): NytBook {
  const found: NytReview[] = [];
  const seen = new Set<string>();
  for (const review of reviews) {
    if (!review.url || !sameBook(book, review.book_title, review.book_author, review.isbn13)) continue;
    const url = https(review.url);
    if (seen.has(url)) continue;
    seen.add(url);
    const byline = review.byline?.trim() ? titleCase(review.byline.trim().replace(/^by\s+/i, "")) : undefined;
    found.push({
      headline: byline ? `Reviewed by ${byline}` : "Review in The New York Times",
      byline,
      date: review.publication_dt && review.publication_dt.slice(0, 4) !== "0000" ? review.publication_dt.slice(0, 10) : undefined,
      summary: review.summary?.trim() || undefined,
      url,
    });
  }

  const entries = history.filter((entry) => sameBook(book, entry.title, entry.author, (entry.isbns ?? []).flatMap((i) => (i.isbn13 ? [i.isbn13] : []))));
  // The best-seller history also links reviews the review search can miss.
  for (const entry of entries) {
    for (const links of entry.reviews ?? []) {
      for (const [link, headline] of [
        [links.book_review_link, "Review in The New York Times"],
        [links.sunday_review_link, "Review in The New York Times Book Review"],
      ] as const) {
        if (!link || seen.has(https(link))) continue;
        seen.add(https(link));
        found.push({ headline, url: https(link) });
      }
    }
  }
  found.sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));

  // A week on two lists (hardcover and e-book) is still one week on the list.
  const weeks = new Set<string>();
  const lists = new Set<string>();
  let bestRank = Infinity;
  let firstDate: string | undefined;
  for (const entry of entries) {
    for (const rank of entry.ranks_history ?? []) {
      const date = rank.published_date ?? rank.bestsellers_date;
      if (!date || !rank.rank) continue;
      weeks.add(date);
      if (rank.display_name || rank.list_name) lists.add((rank.display_name || rank.list_name)!);
      bestRank = Math.min(bestRank, rank.rank);
      if (!firstDate || date < firstDate) firstDate = date;
    }
  }
  return {
    reviews: found.slice(0, 6),
    bestseller: weeks.size ? { weeks: weeks.size, bestRank, lists: [...lists].slice(0, 3), firstDate } : undefined,
  };
}

export async function findOnNyt(book: Book, key: string): Promise<NytBook | undefined> {
  const title = book.title.split(/[:(]/)[0].trim();
  const [reviews, history] = await Promise.allSettled([
    getJson<{ results?: NytReviewResult[] }>("reviews.json", { title }, key),
    getJson<{ results?: NytHistoryResult[] }>("lists/best-sellers/history.json", book.authors[0] ? { title, author: book.authors[0] } : { title }, key),
  ]);
  // One answer is enough to show something; with neither (a wrong key, no connection), the source failed.
  if (reviews.status === "rejected" && history.status === "rejected") throw reviews.reason;
  const value = <T>(settled: PromiseSettledResult<{ results?: T[] } | undefined>) => (settled.status === "fulfilled" ? (settled.value?.results ?? []) : []);
  const result = fromNyt(book, value(reviews), value(history));
  return result.reviews.length || result.bestseller ? result : undefined;
}
