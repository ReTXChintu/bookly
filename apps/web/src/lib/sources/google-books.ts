import { getSetting } from "../db";
import type { Book } from "../types";

const BASE = "https://www.googleapis.com/books/v1";

export type GoogleVolume = {
  id: string;
  volumeInfo?: {
    title?: string;
    subtitle?: string;
    authors?: string[];
    description?: string;
    publishedDate?: string;
    pageCount?: number;
    categories?: string[];
    averageRating?: number;
    ratingsCount?: number;
    imageLinks?: { thumbnail?: string; smallThumbnail?: string };
    industryIdentifiers?: { type: string; identifier: string }[];
  };
  userInfo?: {
    isPurchased?: boolean;
    isUploaded?: boolean;
    readingPosition?: GoogleReadingPosition;
  };
};

export type GoogleReadingPosition = {
  updated?: string;
  gbTextPosition?: string;
  gbImagePosition?: string;
  epubCfiPosition?: string;
  pdfPosition?: string;
};

/** Google returns descriptions as HTML on single-volume lookups. */
function htmlToText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function bookFromGoogle(volume: GoogleVolume): Book {
  const info = volume.volumeInfo ?? {};
  const cover = info.imageLinks?.thumbnail ?? info.imageLinks?.smallThumbnail;
  return {
    id: `g_${volume.id}`,
    title: info.title ?? "Untitled",
    subtitle: info.subtitle,
    authors: info.authors ?? [],
    description: info.description ? htmlToText(info.description) : undefined,
    coverUrl: cover?.replace(/^http:/, "https:").replace("&edge=curl", ""),
    published: info.publishedDate,
    pageCount: info.pageCount || undefined,
    categories: info.categories ?? [],
    isbn13: info.industryIdentifiers?.find((i) => i.type === "ISBN_13")?.identifier,
    googleId: volume.id,
    ratings: info.averageRating ? { google: { average: info.averageRating, count: info.ratingsCount ?? 0 } } : {},
  };
}

/** Without an API key Google shares one small daily quota among all anonymous callers. */
export class GoogleQuotaError extends Error {
  constructor() {
    super("Google Books daily limit reached");
  }
}

function fail(action: string, status: number): never {
  if (status === 429) throw new GoogleQuotaError();
  throw new Error(`Google Books ${action} failed (${status})`);
}

function withKey(url: string): string {
  const key = getSetting("google_api_key");
  return key ? `${url}${url.includes("?") ? "&" : "?"}key=${encodeURIComponent(key)}` : url;
}

export async function searchGoogle(query: string, limit = 24): Promise<Book[]> {
  const url = withKey(`${BASE}/volumes?q=${encodeURIComponent(query)}&maxResults=${limit}&printType=books`);
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) fail("search", res.status);
  const data = (await res.json()) as { items?: GoogleVolume[] };
  return (data.items ?? []).map(bookFromGoogle);
}

export async function getGoogleVolume(volumeId: string): Promise<Book | undefined> {
  const res = await fetch(withKey(`${BASE}/volumes/${encodeURIComponent(volumeId)}`), { cache: "no-store" });
  if (res.status === 404) return undefined;
  if (!res.ok) fail("lookup", res.status);
  return bookFromGoogle((await res.json()) as GoogleVolume);
}

/** Best match for a book we know from elsewhere, by ISBN when we have one. */
export async function findOnGoogle(book: Pick<Book, "title" | "authors" | "isbn13">): Promise<Book | undefined> {
  const query = book.isbn13
    ? `isbn:${book.isbn13}`
    : `intitle:"${book.title}"${book.authors[0] ? ` inauthor:"${book.authors[0]}"` : ""}`;
  const [first] = await searchGoogle(query, 1);
  return first;
}
