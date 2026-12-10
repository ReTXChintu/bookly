import type { Book } from "../types";

/**
 * Apple Books, through Apple's public search and customer-review feeds.
 * No key or account is needed. It gives a reader rating and written reader reviews.
 */
const HEADERS = { "User-Agent": "Bookly/0.1 (personal book app)" };
const STORES = ["us", "gb"]; // the two English-language stores with the most reviews

export type AppleReview = { author: string; title?: string; text: string; rating?: number; date?: string; helpful: number };
export type AppleBook = { url: string; average?: number; count?: number; reviews: AppleReview[] };

type SearchResult = { trackId: number; trackName?: string; artistName?: string; averageUserRating?: number; userRatingCount?: number; trackViewUrl?: string };
type Label = { label?: string };
type FeedEntry = { author?: { name?: Label }; title?: Label; content?: Label; updated?: Label; "im:rating"?: Label; "im:voteSum"?: Label };

/** Lower case, no accents or punctuation, no leading article, no subtitle: for comparing titles and names. */
export function plain(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(/[:(\[]| - /)[0]
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/^(the|a|an) /, "")
    .replace(/\s+/g, " ")
    .trim();
}

const lastName = (author: string) => plain(author).split(" ").pop() ?? "";

async function getJson<T>(url: string): Promise<T | undefined> {
  const response = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(8000) });
  return response.ok ? ((await response.json()) as T) : undefined;
}

/** The same book in Apple's catalogue: same title, same author, and of those the edition most readers rated. */
async function findEdition(book: Book): Promise<SearchResult | undefined> {
  const term = encodeURIComponent(`${book.title} ${book.authors[0] ?? ""}`.trim());
  const data = await getJson<{ results?: SearchResult[] }>(`https://itunes.apple.com/search?term=${term}&entity=ebook&country=us&limit=15`);
  const title = plain(book.title);
  const author = book.authors[0] ? lastName(book.authors[0]) : "";
  const matches = (data?.results ?? []).filter((result) => {
    const theirs = plain(result.trackName ?? "");
    const sameTitle = theirs === title || (title.length > 6 && (theirs.startsWith(`${title} `) || title.startsWith(`${theirs} `)));
    return sameTitle && (!author || plain(result.artistName ?? "").includes(author));
  });
  return matches.sort((a, b) => (b.userRatingCount ?? 0) - (a.userRatingCount ?? 0))[0];
}

async function reviewsFrom(store: string, id: number): Promise<AppleReview[]> {
  const data = await getJson<{ feed?: { entry?: FeedEntry | FeedEntry[] } }>(
    `https://itunes.apple.com/${store}/rss/customerreviews/id=${id}/sortBy=mostHelpful/json`,
  ).catch(() => undefined);
  const entries = data?.feed?.entry ? (Array.isArray(data.feed.entry) ? data.feed.entry : [data.feed.entry]) : [];
  return entries.flatMap((entry) => {
    const text = entry.content?.label?.trim();
    if (!text) return [];
    const rating = Number(entry["im:rating"]?.label);
    return [
      {
        author: entry.author?.name?.label ?? "A reader",
        title: entry.title?.label?.trim() || undefined,
        text,
        rating: rating >= 1 && rating <= 5 ? rating : undefined,
        date: entry.updated?.label,
        helpful: Number(entry["im:voteSum"]?.label) || 0,
      },
    ];
  });
}

/** A review as flowing paragraphs of a readable length. */
function tidy(text: string): string {
  let paragraphs = text.split(/\n\s*\n+/).map((part) => part.replace(/\s*\n\s*/g, " ").trim()).filter(Boolean);
  // Some reviews put every phrase on a line of its own; read as prose they are a few sentences.
  if (paragraphs.length > 6) paragraphs = [paragraphs.join(" ")];
  const joined = paragraphs.join("\n\n");
  return joined.length > 900 ? `${joined.slice(0, 900).replace(/\s+\S*$/, "")}…` : joined;
}

export async function findOnApple(book: Book): Promise<AppleBook | undefined> {
  const edition = await findEdition(book);
  if (!edition) return undefined;
  const all = (await Promise.all(STORES.map((store) => reviewsFrom(store, edition.trackId)))).flat();
  // Keep reviews that say something: one-liners ("Loved it!") tell a reader nothing.
  const seen = new Set<string>();
  const reviews = all
    .filter((review) => review.text.length >= 120 && !seen.has(review.text) && seen.add(review.text))
    .sort((a, b) => b.helpful - a.helpful || b.text.length - a.text.length)
    .slice(0, 12)
    .map((review) => ({ ...review, text: tidy(review.text) }));
  return {
    url: (edition.trackViewUrl ?? `https://books.apple.com/us/book/id${edition.trackId}`).replace(/\?uo=\d+$/, ""),
    average: edition.averageUserRating,
    count: edition.userRatingCount,
    reviews,
  };
}
