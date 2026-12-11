import type { Book } from "../types";
import { plain } from "./apple-books";

/**
 * Hardcover, through its GraphQL API with the owner's personal access token
 * (hardcover.app, Settings, Hardcover API). It gives Hardcover's reader rating
 * and written reader reviews. The token needs the read:catalog,
 * read:library:public and read:users scopes. Hardcover allows reader reviews
 * in personal, non-commercial tools like this one.
 *
 * Field names follow Hardcover's published schema (github.com/hardcoverapp/hardcover-docs, schema.graphql).
 * Each request costs one call per top-level field; a book takes two (a search, then the book).
 */
const API = "https://api.hardcover.app/v1/graphql";
const SITE = "https://hardcover.app";
const MAX_REVIEWS = 8;

export type HardcoverReview = { author: string; text: string; rating?: number; date?: string; spoiler: boolean; likes: number };
export type HardcoverBook = { url: string; average?: number; count: number; reviews: HardcoverReview[] };

/** One book in the search results: Hardcover's Typesense index, as `search { results }` returns it. */
export type HardcoverHit = {
  id?: number | string;
  title?: string;
  alternative_titles?: string[];
  author_names?: string[];
  isbns?: string[];
  slug?: string;
  users_count?: number;
};

type UserBook = {
  rating?: number | string | null;
  review_raw?: string | null;
  review?: string | null;
  review_has_spoilers?: boolean | null;
  reviewed_at?: string | null;
  likes_count?: number | null;
  user?: { username?: string | null; name?: string | null } | null;
};

export type HardcoverBookRow = {
  id: number;
  slug?: string | null;
  rating?: number | string | null;
  ratings_count?: number | null;
  user_books?: UserBook[] | null;
};

const SEARCH = `query BooklySearch($q: String!) {
  search(query: $q, query_type: "Book", per_page: 10, page: 1) { results }
}`;

const BOOK = `query BooklyBook($id: Int!, $limit: Int!) {
  books_by_pk(id: $id) {
    id
    slug
    rating
    ratings_count
    user_books(where: { has_review: { _eq: true } }, order_by: [{ likes_count: desc }], limit: $limit) {
      rating
      review_raw
      review
      review_has_spoilers
      reviewed_at
      likes_count
      user { username name }
    }
  }
}`;

async function query<T>(token: string, document: string, variables: Record<string, unknown>): Promise<T | undefined> {
  const response = await fetch(API, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      // Hardcover asks scripts to describe themselves; the token is pasted bare or with its "Bearer " prefix.
      "User-Agent": "Bookly/0.1 (personal book app)",
      Authorization: token.toLowerCase().startsWith("bearer ") ? token : `Bearer ${token}`,
    },
    body: JSON.stringify({ query: document, variables }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`Hardcover answered ${response.status}`);
  const body = (await response.json()) as { data?: T; errors?: unknown };
  if (body.errors || !body.data) throw new Error("Hardcover reported an error");
  return body.data;
}

/** The search hit that is this book: same title (or one of its other titles) and the same author, the most-shelved first. */
export function pickHit(book: Pick<Book, "title" | "authors" | "isbn13">, hits: HardcoverHit[]): HardcoverHit | undefined {
  const title = plain(book.title);
  const author = book.authors[0] ? (plain(book.authors[0]).split(" ").pop() ?? "") : "";
  const matches = hits.filter((hit) => {
    if (hit.id === undefined || hit.id === null) return false;
    if (book.isbn13 && hit.isbns?.includes(book.isbn13)) return true;
    const titles = [hit.title ?? "", ...(hit.alternative_titles ?? [])].map(plain);
    const sameAuthor = !author || (hit.author_names ?? []).some((name) => plain(name).includes(author));
    return titles.includes(title) && sameAuthor;
  });
  return matches.sort((a, b) => (b.users_count ?? 0) - (a.users_count ?? 0))[0];
}

/** Reviews are written in a rich editor; `review_raw` is the plain text, `review` may hold markup. */
function reviewText(row: UserBook): string {
  const raw = row.review_raw?.trim() || (row.review ?? "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>\s*<p[^>]*>/gi, "\n\n").replace(/<[^>]+>/g, "");
  const text = raw
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return text.length > 900 ? `${text.slice(0, 900).replace(/\s+\S*$/, "")}…` : text;
}

/** Hardcover's rating and reviews for a book row, as Bookly shows them. */
export function fromBookRow(row: HardcoverBookRow): HardcoverBook {
  const average = Number(row.rating);
  const reviews = (row.user_books ?? []).flatMap((entry) => {
    const text = reviewText(entry);
    // One-liners tell a reader nothing, as with Apple's reviews.
    if (text.length < 80) return [];
    const rating = Number(entry.rating);
    return [
      {
        author: entry.user?.username ? `@${entry.user.username}` : entry.user?.name || "A reader",
        text,
        rating: rating >= 0.5 && rating <= 5 ? rating : undefined,
        date: entry.reviewed_at ?? undefined,
        spoiler: Boolean(entry.review_has_spoilers),
        likes: entry.likes_count ?? 0,
      },
    ];
  });
  return {
    url: row.slug ? `${SITE}/books/${row.slug}` : SITE,
    average: Number.isFinite(average) && average > 0 ? average : undefined,
    count: row.ratings_count ?? 0,
    reviews: reviews.slice(0, MAX_REVIEWS),
  };
}

export async function findOnHardcover(book: Book, token: string): Promise<HardcoverBook | undefined> {
  const q = `${book.title} ${book.authors[0] ?? ""}`.trim();
  const found = await query<{ search?: { results?: { hits?: { document?: HardcoverHit }[] } | null } }>(token, SEARCH, { q });
  const hits = (found?.search?.results?.hits ?? []).flatMap((hit) => (hit.document ? [hit.document] : []));
  const hit = pickHit(book, hits);
  if (!hit) return undefined;
  const data = await query<{ books_by_pk?: HardcoverBookRow | null }>(token, BOOK, { id: Number(hit.id), limit: MAX_REVIEWS * 2 });
  return data?.books_by_pk ? fromBookRow(data.books_by_pk) : undefined;
}
