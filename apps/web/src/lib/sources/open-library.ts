import type { Book } from "../types";

const BASE = "https://openlibrary.org";
const FIELDS =
  "key,title,subtitle,author_name,first_publish_year,cover_i,isbn,ratings_average,ratings_count,number_of_pages_median,subject," +
  "editions,editions.title,editions.cover_i,editions.isbn,ebook_access,ia";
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
  ebook_access?: string;
  ia?: string[];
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
    ebookAccess: doc.ebook_access,
    iaIds: doc.ia?.slice(0, 12),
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

/** Several works at once, by work id, in one request. Works Open Library has merged away are left out. */
export async function getWorks(workIds: string[]): Promise<Book[]> {
  if (workIds.length === 0) return [];
  const qs = new URLSearchParams({
    q: `key:(${workIds.map((id) => `/works/${id}`).join(" OR ")})`,
    fields: FIELDS,
    lang: "en",
    limit: String(workIds.length),
  });
  const res = await fetch(`${BASE}/search.json?${qs}`, { headers: HEADERS, cache: "no-store", signal: AbortSignal.timeout(12_000) });
  if (!res.ok) throw new Error(`Open Library search failed (${res.status})`);
  return (((await res.json()) as { docs?: SearchDoc[] }).docs ?? []).map(bookFromDoc);
}

/** The closest few matches for a title by an author, with a time limit. */
export async function findWorks(title: string, author: string | undefined): Promise<Book[]> {
  const params: Record<string, string> = { title, fields: FIELDS, lang: "en", limit: "5" };
  if (author) params.author = author;
  const res = await fetch(`${BASE}/search.json?${new URLSearchParams(params)}`, { headers: HEADERS, cache: "no-store", signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`Open Library search failed (${res.status})`);
  const docs = ((await res.json()) as { docs?: SearchDoc[] }).docs ?? [];
  return docs.map(bookFromDoc);
}

export type AuthorWork = Book & { readers: number };

/** An author's works with English editions, the ones most readers have shelved first. */
export async function getAuthorWorks(authorKey: string, limit: number): Promise<AuthorWork[]> {
  const qs = new URLSearchParams({
    q: `author_key:${authorKey} language:eng`,
    sort: "readinglog",
    fields: `${FIELDS},readinglog_count,author_key`,
    lang: "en",
    limit: String(limit),
  });
  const res = await fetch(`${BASE}/search.json?${qs}`, { headers: HEADERS, cache: "no-store", signal: AbortSignal.timeout(12_000) });
  if (!res.ok) throw new Error(`Open Library search failed (${res.status})`);
  const docs = ((await res.json()) as { docs?: (SearchDoc & { readinglog_count?: number; author_key?: string[] })[] }).docs ?? [];
  // Only works the author wrote themself, first or second named: not anthologies with a hundred contributors.
  return docs
    .filter((doc) => (doc.author_key ?? []).slice(0, 2).includes(authorKey) && (doc.author_key ?? []).length <= 4)
    .map((doc) => ({ ...bookFromDoc(doc), readers: doc.readinglog_count ?? 0 }));
}

export type OpenLibraryAuthor = {
  key: string;
  name: string;
  bio?: string;
  birth?: string;
  death?: string;
  photoUrl?: string;
  wikidata?: string;
  wikipedia?: string;
};

/** An author's own record: name, dates, photo and biography. */
export async function getAuthor(key: string): Promise<OpenLibraryAuthor | undefined> {
  const res = await fetch(`${BASE}/authors/${key}.json`, { headers: HEADERS, cache: "no-store", signal: AbortSignal.timeout(10_000) });
  if (res.status === 404) return undefined;
  if (!res.ok) throw new Error(`Open Library author lookup failed (${res.status})`);
  const data = (await res.json()) as {
    name?: string;
    bio?: string | { value?: string };
    birth_date?: string;
    death_date?: string;
    photos?: number[];
    wikipedia?: string;
    remote_ids?: { wikidata?: string };
    links?: { url?: string }[];
    type?: { key?: string };
    location?: string;
  };
  // A merged author is left behind as a redirect to the one that was kept.
  if (data.type?.key === "/type/redirect" && data.location) return getAuthor(data.location.replace("/authors/", ""));
  const bio = typeof data.bio === "string" ? data.bio : data.bio?.value;
  const photo = data.photos?.find((id) => id > 0);
  return {
    key,
    name: data.name ?? "Unknown author",
    bio: bio?.trim() || undefined,
    birth: data.birth_date,
    death: data.death_date,
    photoUrl: photo ? `https://covers.openlibrary.org/a/id/${photo}-M.jpg` : undefined,
    wikidata: data.remote_ids?.wikidata,
    wikipedia: data.wikipedia ?? data.links?.find((link) => link.url?.includes("wikipedia.org"))?.url,
  };
}

/** Authors with this name, the one with the most works first. */
export async function searchAuthors(name: string): Promise<{ key: string; name: string; alternateNames: string[]; workCount: number }[]> {
  const qs = new URLSearchParams({ q: name, limit: "10" });
  const res = await fetch(`${BASE}/search/authors.json?${qs}`, { headers: HEADERS, cache: "no-store", signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`Open Library author search failed (${res.status})`);
  const docs = ((await res.json()) as { docs?: { key: string; name?: string; alternate_names?: string[]; work_count?: number }[] }).docs ?? [];
  return docs
    .map((doc) => ({ key: doc.key.replace("/authors/", ""), name: doc.name ?? "", alternateNames: doc.alternate_names ?? [], workCount: doc.work_count ?? 0 }))
    .sort((a, b) => b.workCount - a.workCount);
}

/** How a work's editions name its series ("The Expanse, Book 1", "Dune (1)"), with how many editions say each. */
export async function getEditionSeries(workId: string): Promise<Map<string, number>> {
  const res = await fetch(`${BASE}/works/${workId}/editions.json?limit=100`, { headers: HEADERS, cache: "no-store", signal: AbortSignal.timeout(10_000) });
  const counts = new Map<string, number>();
  if (!res.ok) return counts;
  for (const edition of ((await res.json()) as { entries?: { series?: string[]; languages?: { key?: string }[] }[] }).entries ?? []) {
    // English editions only: "Duna #1" and "Kroniki Diuny" are the same series under other names.
    if (edition.languages?.length && !edition.languages.some((language) => language.key === "/languages/eng")) continue;
    for (const name of edition.series ?? []) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return counts;
}

/** English-language works Open Library files under a series name. */
export async function searchSeries(name: string, limit = 40): Promise<Book[]> {
  const qs = new URLSearchParams({ q: `series:"${name.replace(/"/g, "")}" language:eng`, fields: FIELDS, lang: "en", limit: String(limit) });
  const res = await fetch(`${BASE}/search.json?${qs}`, { headers: HEADERS, cache: "no-store", signal: AbortSignal.timeout(12_000) });
  if (!res.ok) throw new Error(`Open Library search failed (${res.status})`);
  return (((await res.json()) as { docs?: SearchDoc[] }).docs ?? []).map(bookFromDoc);
}

/**
 * One page of the English-language works matching an Open Library query, most shelved by readers
 * first (pages count from 1). For the endless feed, which goes one page deeper each time it runs low.
 */
export async function subjectPage(query: string, page: number, limit: number): Promise<{ books: Book[]; found: number }> {
  const qs = new URLSearchParams({
    q: `${query} language:eng`,
    sort: "readinglog",
    fields: FIELDS,
    lang: "en",
    limit: String(limit),
    page: String(page),
  });
  const res = await fetch(`${BASE}/search.json?${qs}`, { headers: HEADERS, cache: "no-store", signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`Open Library search failed (${res.status})`);
  const data = (await res.json()) as { docs?: SearchDoc[]; numFound?: number };
  return { books: (data.docs ?? []).map(bookFromDoc), found: data.numFound ?? 0 };
}
