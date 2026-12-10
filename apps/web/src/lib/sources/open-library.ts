import type { Book } from "../types";

const BASE = "https://openlibrary.org";
const FIELDS =
  "key,title,subtitle,author_name,first_publish_year,cover_i,isbn,ratings_average,ratings_count,number_of_pages_median,subject," +
  "editions,editions.title,editions.cover_i,editions.isbn";
// Open Library asks automated clients to identify themselves.
const HEADERS = { "User-Agent": "Bookly/0.1 (personal book app)" };

type SearchDoc = {
  key: string;
  title?: string;
  subtitle?: string;
  author_name?: string[];
  first_publish_year?: number;
  cover_i?: number;
  isbn?: string[];
  ratings_average?: number;
  ratings_count?: number;
  number_of_pages_median?: number;
  subject?: string[];
  /** The edition that best matches the search and the requested language. */
  editions?: { docs?: { title?: string; cover_i?: number; isbn?: string[] }[] };
};

function bookFromDoc(doc: SearchDoc): Book {
  const workId = doc.key.replace("/works/", "");
  // A work is titled in its original language ("O Alquimista"); the English edition has the title readers know.
  const edition = doc.editions?.docs?.[0];
  const cover = edition?.cover_i ?? doc.cover_i;
  return {
    id: `ol_${workId}`,
    title: edition?.title ?? doc.title ?? "Untitled",
    subtitle: doc.subtitle,
    authors: doc.author_name ?? [],
    coverUrl: cover ? `https://covers.openlibrary.org/b/id/${cover}-M.jpg` : undefined,
    published: doc.first_publish_year ? String(doc.first_publish_year) : undefined,
    pageCount: doc.number_of_pages_median,
    categories: (doc.subject ?? []).slice(0, 6),
    isbn13: (edition?.isbn ?? doc.isbn)?.find((i) => i.length === 13),
    openLibraryKey: workId,
    ratings: doc.ratings_count
      ? { openlibrary: { average: doc.ratings_average ?? 0, count: doc.ratings_count } }
      : {},
  };
}

async function search(params: Record<string, string>, limit: number): Promise<Book[]> {
  const qs = new URLSearchParams({ ...params, fields: FIELDS, lang: "en", limit: String(limit) });
  const res = await fetch(`${BASE}/search.json?${qs}`, { headers: HEADERS, cache: "no-store" });
  if (!res.ok) throw new Error(`Open Library search failed (${res.status})`);
  const data = (await res.json()) as { docs?: SearchDoc[] };
  return (data.docs ?? []).map(bookFromDoc);
}

export function searchOpenLibrary(query: string, limit = 24): Promise<Book[]> {
  return search({ q: query }, limit);
}

/**
 * English-language works matching an Open Library query, the ones most readers have shelved
 * first, with how many works match in all (a subject with few works says more about a book).
 */
export async function mostRead(query: string, limit: number): Promise<{ books: Book[]; found: number }> {
  const qs = new URLSearchParams({ q: `${query} language:eng`, sort: "readinglog", fields: FIELDS, lang: "en", limit: String(limit) });
  const res = await fetch(`${BASE}/search.json?${qs}`, { headers: HEADERS, cache: "no-store", signal: AbortSignal.timeout(12_000) });
  if (!res.ok) throw new Error(`Open Library search failed (${res.status})`);
  const data = (await res.json()) as { docs?: SearchDoc[]; numFound?: number };
  return { books: (data.docs ?? []).map(bookFromDoc), found: data.numFound ?? 0 };
}

/** What a work is about and who wrote it, for finding books like it. */
export async function getWorkTaste(workId: string): Promise<{ authorKeys: string[]; authorNames: string[]; subjects: string[] } | undefined> {
  const qs = new URLSearchParams({ q: `key:/works/${workId}`, fields: "author_key,author_name,subject", limit: "1" });
  const res = await fetch(`${BASE}/search.json?${qs}`, { headers: HEADERS, cache: "no-store", signal: AbortSignal.timeout(10_000) });
  if (!res.ok) return undefined;
  const doc = ((await res.json()) as { docs?: { author_key?: string[]; author_name?: string[]; subject?: string[] }[] }).docs?.[0];
  return doc ? { authorKeys: doc.author_key ?? [], authorNames: doc.author_name ?? [], subjects: doc.subject ?? [] } : undefined;
}

/** The works Open Library's readers picked up most this week, English editions only. */
export async function getTrending(limit: number): Promise<Book[]> {
  const res = await fetch(`${BASE}/trending/weekly.json?limit=${limit}`, { headers: HEADERS, cache: "no-store", signal: AbortSignal.timeout(10_000) });
  if (!res.ok) return [];
  const works = ((await res.json()) as { works?: (SearchDoc & { language?: string[] })[] }).works ?? [];
  return works.filter((work) => !work.language || work.language.includes("eng")).map(bookFromDoc);
}

export async function getOpenLibraryWork(workId: string): Promise<Book | undefined> {
  const [book] = await search({ q: `key:/works/${workId}` }, 1);
  if (!book) return undefined;
  book.description = await getWorkDescription(workId);
  return book;
}

export async function getWorkDescription(workId: string): Promise<string | undefined> {
  const res = await fetch(`${BASE}/works/${workId}.json`, { headers: HEADERS, cache: "no-store" });
  if (!res.ok) return undefined;
  const work = (await res.json()) as { description?: string | { value?: string } };
  const text = typeof work.description === "string" ? work.description : work.description?.value;
  return text?.trim() || undefined;
}

/** Best match for a book we know from elsewhere, by ISBN when we have one. */
export async function findOnOpenLibrary(book: Pick<Book, "title" | "authors" | "isbn13">): Promise<Book | undefined> {
  if (book.isbn13) {
    const [byIsbn] = await search({ isbn: book.isbn13 }, 1);
    if (byIsbn) return byIsbn;
  }
  const params: Record<string, string> = { title: book.title };
  if (book.authors[0]) params.author = book.authors[0];
  const [byTitle] = await search(params, 1);
  return byTitle;
}

export type OpenLibraryReaders = {
  /** How many ratings of 1, 2, 3, 4 and 5 stars. */
  stars?: [number, number, number, number, number];
  wantToRead: number;
  reading: number;
  read: number;
};

/** How Open Library's readers rated and shelved a work. */
export async function getWorkReaders(workId: string): Promise<OpenLibraryReaders | undefined> {
  const get = async <T>(name: string) => {
    const response = await fetch(`${BASE}/works/${workId}/${name}.json`, { headers: HEADERS, signal: AbortSignal.timeout(8000) });
    return response.ok ? ((await response.json()) as T) : undefined;
  };
  const [ratings, shelves] = await Promise.all([
    get<{ counts?: Record<string, number> }>("ratings").catch(() => undefined),
    get<{ counts?: { want_to_read?: number; currently_reading?: number; already_read?: number } }>("bookshelves").catch(() => undefined),
  ]);
  if (!ratings && !shelves) return undefined;
  const counts = ratings?.counts;
  const total = (shelves?.counts?.want_to_read ?? 0) + (shelves?.counts?.already_read ?? 0) + Object.values(counts ?? {}).reduce((sum, n) => sum + n, 0);
  if (total === 0) return undefined; // nobody has rated or shelved it
  return {
    stars: counts ? [counts["1"] ?? 0, counts["2"] ?? 0, counts["3"] ?? 0, counts["4"] ?? 0, counts["5"] ?? 0] : undefined,
    wantToRead: shelves?.counts?.want_to_read ?? 0,
    reading: shelves?.counts?.currently_reading ?? 0,
    read: shelves?.counts?.already_read ?? 0,
  };
}
