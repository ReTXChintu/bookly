import { db, getSetting } from "./db";
import { findOnGoogle, getGoogleVolume, GoogleQuotaError, searchGoogle } from "./sources/google-books";
import { findOnOpenLibrary, getOpenLibraryWork, getWorkDescription, searchOpenLibrary } from "./sources/open-library";
import { noteAccess } from "./free-editions";
import type { Book, ShelfBook, ShelfEntry, ShelfStatus } from "./types";

type BookRow = {
  id: string;
  title: string;
  subtitle: string | null;
  authors: string;
  description: string | null;
  cover_url: string | null;
  published: string | null;
  page_count: number | null;
  categories: string;
  isbn13: string | null;
  google_id: string | null;
  openlibrary_key: string | null;
  ratings: string;
  enriched: number;
};

type ShelfRow = {
  book_id: string;
  status: ShelfStatus;
  owned: number;
  my_rating: number | null;
  notes: string | null;
  progress: number;
  progress_at: string | null;
  play_position: string | null;
  play_position_at: string | null;
  added_at: string;
};

function bookFromRow(row: BookRow): Book {
  return {
    id: row.id,
    title: row.title,
    subtitle: row.subtitle ?? undefined,
    authors: JSON.parse(row.authors),
    description: row.description ?? undefined,
    coverUrl: row.cover_url ?? undefined,
    published: row.published ?? undefined,
    pageCount: row.page_count ?? undefined,
    categories: JSON.parse(row.categories),
    isbn13: row.isbn13 ?? undefined,
    googleId: row.google_id ?? undefined,
    openLibraryKey: row.openlibrary_key ?? undefined,
    ratings: JSON.parse(row.ratings),
  };
}

function shelfFromRow(row: ShelfRow): ShelfEntry {
  return {
    bookId: row.book_id,
    status: row.status,
    owned: row.owned === 1,
    myRating: row.my_rating ?? undefined,
    notes: row.notes ?? undefined,
    progress: row.progress,
    progressAt: row.progress_at ?? undefined,
    playPosition: row.play_position ?? undefined,
    playPositionAt: row.play_position_at ?? undefined,
    addedAt: row.added_at,
  };
}

export function saveBook(book: Book, enriched: boolean): void {
  db()
    .prepare(
      `INSERT INTO books (id, title, subtitle, authors, description, cover_url, published, page_count,
                          categories, isbn13, google_id, openlibrary_key, ratings, enriched, fetched_at)
       VALUES (@id, @title, @subtitle, @authors, @description, @coverUrl, @published, @pageCount,
               @categories, @isbn13, @googleId, @openLibraryKey, @ratings, @enriched, @fetchedAt)
       ON CONFLICT(id) DO UPDATE SET
         -- A quick record (from a search or the feed) does not rename a book already looked up in full:
         -- a search can return another edition's title ("Alchemik") for the same work.
         title = CASE WHEN excluded.enriched = 1 OR books.enriched = 0 THEN excluded.title ELSE books.title END,
         subtitle = CASE WHEN excluded.enriched = 1 OR books.enriched = 0 THEN excluded.subtitle ELSE books.subtitle END,
         authors = CASE WHEN excluded.enriched = 1 OR books.enriched = 0 THEN excluded.authors ELSE books.authors END,
         description = COALESCE(excluded.description, books.description),
         cover_url = COALESCE(excluded.cover_url, books.cover_url),
         published = COALESCE(excluded.published, books.published),
         page_count = COALESCE(excluded.page_count, books.page_count),
         categories = CASE WHEN excluded.enriched = 1 OR books.enriched = 0 THEN excluded.categories ELSE books.categories END,
         isbn13 = COALESCE(excluded.isbn13, books.isbn13),
         google_id = COALESCE(excluded.google_id, books.google_id),
         openlibrary_key = COALESCE(excluded.openlibrary_key, books.openlibrary_key),
         ratings = CASE WHEN excluded.enriched = 1 THEN excluded.ratings ELSE books.ratings END,
         enriched = MAX(books.enriched, excluded.enriched),
         fetched_at = excluded.fetched_at`,
    )
    .run({
      id: book.id,
      title: book.title,
      subtitle: book.subtitle ?? null,
      authors: JSON.stringify(book.authors),
      description: book.description ?? null,
      coverUrl: book.coverUrl ?? null,
      published: book.published ?? null,
      pageCount: book.pageCount ?? null,
      categories: JSON.stringify(book.categories),
      isbn13: book.isbn13 ?? null,
      googleId: book.googleId ?? null,
      openLibraryKey: book.openLibraryKey ?? null,
      ratings: JSON.stringify(book.ratings),
      enriched: enriched ? 1 : 0,
      fetchedAt: new Date().toISOString(),
    });
}

function storedBook(id: string): { book: Book; enriched: boolean } | undefined {
  const row = db().prepare("SELECT * FROM books WHERE id = ?").get(id) as BookRow | undefined;
  return row ? { book: bookFromRow(row), enriched: row.enriched === 1 } : undefined;
}

/**
 * Fill in what the other catalogue knows: its rating, and anything the first one lacked.
 * `complete` is false when the other catalogue could not be reached, so it is tried again next time.
 */
async function enrich(book: Book): Promise<{ book: Book; complete: boolean }> {
  let other: Book | undefined;
  try {
    other = book.googleId ? await findOnOpenLibrary(book) : await findOnGoogle(book);
  } catch {
    return { book, complete: false };
  }
  if (!other) return { book, complete: true };
  const merged: Book = {
    ...book,
    subtitle: book.subtitle ?? other.subtitle,
    description: book.description ?? other.description,
    coverUrl: book.coverUrl ?? other.coverUrl,
    published: book.published ?? other.published,
    pageCount: book.pageCount ?? other.pageCount,
    categories: book.categories.length ? book.categories : other.categories,
    isbn13: book.isbn13 ?? other.isbn13,
    googleId: book.googleId ?? other.googleId,
    openLibraryKey: book.openLibraryKey ?? other.openLibraryKey,
    ratings: { ...other.ratings, ...book.ratings },
  };
  if (!merged.description && merged.openLibraryKey) {
    merged.description = await getWorkDescription(merged.openLibraryKey).catch(() => undefined);
  }
  return { book: merged, complete: true };
}

/** A book by id, fetched and cross-referenced the first time it is opened. */
export async function loadBook(id: string): Promise<Book | undefined> {
  const stored = storedBook(id);
  if (stored?.enriched) return stored.book;

  let book = stored?.book;
  try {
    if (id.startsWith("g_")) {
      book = (await getGoogleVolume(id.slice(2))) ?? book;
    } else if (id.startsWith("ol_") && book) {
      // Keep the record saved from search: looked up by id alone, Open Library
      // returns whichever edition it likes, often not the English one.
      book.description ??= await getWorkDescription(id.slice(3));
    } else if (id.startsWith("ol_")) {
      book = await getOpenLibraryWork(id.slice(3));
    }
  } catch (error) {
    if (!book) throw error; // nothing saved to fall back on
  }
  if (!book) return undefined;

  const enriched = await enrich(book);
  saveBook(enriched.book, enriched.complete);
  return enriched.book;
}

function matchKey(book: Book): string {
  const title = book.title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const author = (book.authors[0] ?? "").toLowerCase().split(/\s+/).pop() ?? "";
  return `${title}|${author}`;
}

export type SearchOutcome = { books: Book[]; notices: string[] };

/** Search both catalogues and fold duplicates together, keeping each one's rating. */
export async function searchBooks(query: string): Promise<SearchOutcome> {
  const [google, openLibrary] = await Promise.allSettled([searchGoogle(query), searchOpenLibrary(query)]);
  const notices: string[] = [];
  if (google.status === "rejected") {
    notices.push(
      google.reason instanceof GoogleQuotaError
        ? getSetting("google_api_key")
          ? "Google Books has reached its daily limit for your API key, so its results are missing."
          : "Google Books has reached its shared daily limit, so its results are missing. Add a Google Books API key in Admin to get your own limit."
        : "Google Books did not respond, so its results are missing.",
    );
  }
  if (openLibrary.status === "rejected") notices.push("Open Library did not respond, so its results are missing.");

  const byKey = new Map<string, Book>();
  for (const book of google.status === "fulfilled" ? google.value : []) {
    if (!byKey.has(matchKey(book))) byKey.set(matchKey(book), book);
  }
  for (const book of openLibrary.status === "fulfilled" ? openLibrary.value : []) {
    const existing = byKey.get(matchKey(book));
    if (existing) {
      existing.ratings = { ...book.ratings, ...existing.ratings };
      existing.coverUrl ??= book.coverUrl;
      existing.openLibraryKey ??= book.openLibraryKey;
      existing.ebookAccess ??= book.ebookAccess;
      existing.iaIds ??= book.iaIds;
    } else {
      byKey.set(matchKey(book), book);
    }
  }
  const books = [...byKey.values()];
  // Saved so a result opens instantly, under the title and cover shown here.
  for (const book of books) saveBook(book, false);
  // Which of them Internet Archive offers freely, so the free edition can be linked without asking again.
  noteAccess(books);
  return { books, notices };
}

// --- shelves ---------------------------------------------------------------

export function getShelfEntry(bookId: string): ShelfEntry | undefined {
  const row = db().prepare("SELECT * FROM shelf WHERE book_id = ?").get(bookId) as ShelfRow | undefined;
  return row ? shelfFromRow(row) : undefined;
}

export function listShelf(): ShelfBook[] {
  const rows = db()
    .prepare(
      `SELECT books.*, shelf.* FROM shelf JOIN books ON books.id = shelf.book_id
       ORDER BY COALESCE(shelf.progress_at, shelf.added_at) DESC`,
    )
    .all() as (BookRow & ShelfRow)[];
  return rows.map((row) => ({ ...bookFromRow(row), shelf: shelfFromRow(row) }));
}

/** Put a book on a shelf, or move it. The book must already be saved. */
export function setStatus(bookId: string, status: ShelfStatus): void {
  db()
    .prepare(
      `INSERT INTO shelf (book_id, status, added_at) VALUES (?, ?, ?)
       ON CONFLICT(book_id) DO UPDATE SET status = excluded.status`,
    )
    .run(bookId, status, new Date().toISOString());
  if (status === "read") setProgress(bookId, 1);
}

export function setProgress(bookId: string, progress: number, at = new Date().toISOString()): void {
  const clamped = Math.min(1, Math.max(0, progress));
  db().prepare("UPDATE shelf SET progress = ?, progress_at = ? WHERE book_id = ?").run(clamped, at, bookId);
}

export function setMyRating(bookId: string, rating: number | undefined): void {
  db().prepare("UPDATE shelf SET my_rating = ? WHERE book_id = ?").run(rating ?? null, bookId);
}

export function setNotes(bookId: string, notes: string): void {
  db().prepare("UPDATE shelf SET notes = ? WHERE book_id = ?").run(notes.trim() || null, bookId);
}

export function removeFromShelf(bookId: string): void {
  db().prepare("DELETE FROM shelf WHERE book_id = ?").run(bookId);
}
