import { listShelf, saveBook } from "./books";
import { db } from "./db";
import { plain } from "./sources/apple-books";
import { findWorks, getEditionSeries, getWorks, searchSeries } from "./sources/open-library";
import { findBookItem, getSeries, sameTitle, type WikidataSeries } from "./sources/wikidata";
import type { Book, Rating, ShelfBook, ShelfStatus } from "./types";

/**
 * The series a book belongs to and the books in it, in reading order, from free sources:
 * Wikidata first (it numbers the books), Open Library's edition records when Wikidata has nothing.
 * Each series is kept, and which series a book is in is kept per book, for a week.
 */
export type SeriesBook = {
  /** The Bookly book id, when the book was found in Open Library (or is the book the series was looked up for). */
  id?: string;
  title: string;
  authors: string[];
  coverUrl?: string;
  year?: string;
  ratings: Book["ratings"];
  /** Its place as the source gives it: "1", "2", "0.5". */
  position?: string;
  /** Open Library's title when it differs, for recognising the book on the shelves. */
  otherTitle?: string;
};

export type Series = {
  /** `wd:Q…` or `ol:<name>` */
  id: string;
  name: string;
  source: "wikidata" | "openlibrary";
  url: string;
  /** "number": in the order the source numbers them. "published": the source gives no numbers, so in order of publication. */
  order: "number" | "published";
  /** Numbered books in order, then the others the series includes (novellas, companions). */
  books: SeriesBook[];
  fetchedAt: string;
};

/** A series as one book's page shows it: which book this is, which are on the shelves, which to read next. */
export type SeriesView = Omit<Series, "fetchedAt" | "books"> & {
  /** How many books have a whole number: "of 9". */
  total: number;
  /** This book's place, "2", when the series numbers it. */
  position?: string;
  books: (SeriesBook & { current: boolean; status?: ShelfStatus; next: boolean })[];
  /** "Read next" after a book that was finished or started, "Start here" when none was. */
  nextLabel?: string;
};

export type NextInSeries = {
  /** The next book to read. */
  book: Book;
  /** The series' name, "The Expanse". */
  series: string;
  /** The next book's number in the series, 3. */
  position: number;
  /** The title of the book finished (or being read) before it. */
  after: string;
  afterPosition: number;
  /** "read" when the book before it was finished, "reading" when it is being read. */
  afterStatus: "read" | "reading";
  /** The shelf the next book is already on, if any ("want"). */
  status?: ShelfStatus;
  /** "You finished book 2 of The Expanse; book 3 is Abaddon's Gate." */
  reason: string;
};

const KEEP_MS = 7 * 86_400_000;
const pending = new Map<string, Promise<Series | null>>();

// The tables live with the code that uses them, so the shared schema in db.ts stays untouched.
const holder = globalThis as unknown as { booklySeriesTables?: boolean };
function tables() {
  const conn = db();
  if (!holder.booklySeriesTables) {
    conn.exec(`
      CREATE TABLE IF NOT EXISTS series_lists (
        series_id  TEXT PRIMARY KEY,
        body       TEXT NOT NULL,
        fetched_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS series_books (
        book_id    TEXT PRIMARY KEY REFERENCES books(id) ON DELETE CASCADE,
        series_id  TEXT,
        fetched_at TEXT NOT NULL
      );`);
    holder.booklySeriesTables = true;
  }
  return conn;
}

const lastName = (author: string) => plain(author).split(" ").pop() ?? "";
const sameAuthor = (a: string[], b: string[]) => !a.length || !b.length || a.some((x) => b.some((y) => lastName(x) === lastName(y)));
const isWhole = (position?: string) => Boolean(position && /^\d+$/.test(position));

function bestRating(ratings: Book["ratings"]): Rating | undefined {
  return Object.values(ratings).sort((a, b) => b.count - a.count)[0];
}

// --- the cache ---------------------------------------------------------------

function storedSeries(seriesId: string): Series | undefined {
  const row = tables().prepare("SELECT body FROM series_lists WHERE series_id = ?").get(seriesId) as { body: string } | undefined;
  return row ? (JSON.parse(row.body) as Series) : undefined;
}

/** What is kept for a book: undefined when it was never looked up, null when it is in no series. */
function storedFor(bookId: string): { series: Series | null; fetchedAt: string } | undefined {
  const row = tables().prepare("SELECT series_id, fetched_at FROM series_books WHERE book_id = ?").get(bookId) as
    | { series_id: string | null; fetched_at: string }
    | undefined;
  if (!row) return undefined;
  return { series: row.series_id ? (storedSeries(row.series_id) ?? null) : null, fetchedAt: row.fetched_at };
}

/** The series kept for a book, without fetching anything. */
export function cachedSeries(bookId: string): Series | null | undefined {
  return storedFor(bookId)?.series;
}

function keep(book: Book, series: Series | null) {
  const conn = tables();
  const now = new Date().toISOString();
  conn.transaction(() => {
    if (series) {
      conn
        .prepare("INSERT INTO series_lists (series_id, body, fetched_at) VALUES (?, ?, ?) ON CONFLICT(series_id) DO UPDATE SET body = excluded.body, fetched_at = excluded.fetched_at")
        .run(series.id, JSON.stringify(series), series.fetchedAt);
    }
    conn
      .prepare("INSERT INTO series_books (book_id, series_id, fetched_at) VALUES (?, ?, ?) ON CONFLICT(book_id) DO UPDATE SET series_id = excluded.series_id, fetched_at = excluded.fetched_at")
      .run(book.id, series?.id ?? null, now);
    // The other books in the series are in it too: their pages then show it without looking it up again.
    const known = conn.prepare("SELECT 1 FROM books WHERE id = ?");
    for (const member of series?.books ?? []) {
      if (!member.id || member.id === book.id) continue;
      if (!known.get(member.id)) {
        saveBook({ id: member.id, title: member.title, authors: member.authors, coverUrl: member.coverUrl, published: member.year, categories: [], openLibraryKey: member.id.startsWith("ol_") ? member.id.slice(3) : undefined, ratings: member.ratings }, false);
      }
      conn.prepare("INSERT INTO series_books (book_id, series_id, fetched_at) VALUES (?, ?, ?) ON CONFLICT(book_id) DO NOTHING").run(member.id, series!.id, now);
    }
  })();
}

// --- finding the books in a series in Open Library ---------------------------

/** Runs `work` over `items`, a few at a time. */
async function pool<T, R>(items: T[], size: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        results[i] = await work(items[i]);
      }
    }),
  );
  return results;
}

function fromBook(found: Book, title: string, position?: string, year?: string): SeriesBook {
  return {
    id: found.id,
    title,
    authors: found.authors,
    coverUrl: found.coverUrl,
    year: year ?? found.published?.slice(0, 4),
    ratings: found.ratings,
    position,
    otherTitle: plain(found.title) !== plain(title) ? found.title : undefined,
  };
}

/** Each Wikidata book as a Bookly book: by the Open Library ids Wikidata records, else by title and author. */
async function membersFromWikidata(book: Book, series: WikidataSeries, bookItem: string): Promise<SeriesBook[]> {
  const ids = [...new Set(series.members.flatMap((member) => member.openLibrary))];
  const works = await getWorks(ids).catch(() => [] as Book[]);
  const byWork = new Map(works.map((work) => [work.openLibraryKey, work]));

  const books = await pool(series.members, 6, async (member): Promise<SeriesBook> => {
    if (member.id === bookItem) return fromBook(book, member.title, member.ordinal, member.year);
    // Wikidata may name the people behind a pen name (Daniel Abraham and Ty Franck for James S. A. Corey),
    // so the name on the book being looked at is tried first, and either is accepted.
    const authors = sameAuthor(member.authors, book.authors) ? book.authors : member.authors;
    const accepted = (work: Book) => sameTitle(work.title, member.title, series.name) && (sameAuthor(work.authors, book.authors) || sameAuthor(work.authors, member.authors));
    const recorded = member.openLibrary
      .map((key) => byWork.get(key))
      .filter((work): work is Book => Boolean(work && accepted(work)))
      .sort((a, b) => (bestRating(b.ratings)?.count ?? 0) - (bestRating(a.ratings)?.count ?? 0))[0];
    if (recorded) return fromBook(recorded, member.title, member.ordinal, member.year);
    for (const name of [...new Set([book.authors[0], member.authors[0]].filter(Boolean))]) {
      // "Mistborn: The Well of Ascension" is filed in Open Library as "The Well of Ascension".
      for (const title of [...new Set([member.title, member.title.replace(/^[^:]+:\s*/, "")])]) {
        const searched = (await findWorks(title, name).catch(() => [] as Book[])).find(accepted);
        if (searched) return fromBook(searched, member.title, member.ordinal, member.year);
      }
    }
    return { title: member.title, authors, year: member.year, ratings: {}, position: member.ordinal };
  });

  // Numbered books in order, then the rest by year.
  const numbered = books.filter((b) => b.position && Number.isFinite(Number(b.position)));
  const others = books.filter((b) => !numbered.includes(b));
  numbered.sort((a, b) => Number(a.position) - Number(b.position));
  others.sort((a, b) => (a.year ?? "9999").localeCompare(b.year ?? "9999"));
  if (numbered.length === 0) return others; // no numbers at all: publication order
  // One book is sometimes filed twice under the same number (an older and a newer item); keep the one found in Open Library.
  const seen = new Map<string, SeriesBook>();
  for (const b of numbered) {
    const before = seen.get(b.position!);
    if (!before || (!before.id && b.id)) seen.set(b.position!, b);
  }
  return [...seen.values(), ...others];
}

/** "The Expanse, Book 1", "Dune (1)", "The expanse -- bk. 1", "Expanse #1": the name and the number. */
function parseSeriesName(text: string): { name: string; number?: string } | undefined {
  const cleaned = text.replace(/[;.,\s]+$/, "").trim();
  const match = cleaned.match(/^(.*?)[\s,:;#(\-–—]*(?:book|bk\.?|vol\.?|volume|v\.|bd\.?|band|no\.?|number|part|#)?\s*\(?(\d{1,2}(?:\.\d)?)\)?$/i);
  const name = (match ? match[1] : cleaned).replace(/[\s,:;#(\-–—]+$/, "").trim();
  if (!name || name.length < 3 || /^\d+$/.test(name)) return undefined;
  return { name, number: match?.[2] };
}

/** When Wikidata has nothing: the series name the book's English editions give, and the works Open Library files under it. */
async function fromOpenLibrary(book: Book): Promise<Series | null> {
  if (!book.openLibraryKey) return null;
  const counts = await getEditionSeries(book.openLibraryKey);
  // Add up the editions behind each name; only a name that some edition numbers is a series rather than an imprint.
  const names = new Map<string, { name: string; votes: number; numbered: number; numbers: Map<string, number> }>();
  for (const [text, count] of counts) {
    const parsed = parseSeriesName(text);
    if (!parsed) continue;
    const key = plain(parsed.name);
    const entry = names.get(key) ?? { name: parsed.name, votes: 0, numbered: 0, numbers: new Map() };
    entry.votes += count;
    if (parsed.number) {
      entry.numbered += count;
      entry.numbers.set(parsed.number, (entry.numbers.get(parsed.number) ?? 0) + count);
    }
    names.set(key, entry);
  }
  const best = [...names.values()].filter((entry) => entry.numbered > 0).sort((a, b) => b.votes - a.votes)[0];
  if (!best) return null;
  const position = [...best.numbers.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];

  const found = await searchSeries(best.name);
  const books: SeriesBook[] = [];
  for (const work of found) {
    // The author's own books, one of each, and not the boxed sets.
    if (!sameAuthor(work.authors, book.authors)) continue;
    if (/box(ed)? ?set|omnibus|collection|trilogy|series|books? \d+\s*[-–&]\s*\d+|\/|\bset\b/i.test(work.title)) continue;
    if (books.some((b) => sameTitle(b.title, work.title, best.name))) continue;
    books.push(work.id === book.id || work.openLibraryKey === book.openLibraryKey ? fromBook(book, book.title) : fromBook(work, work.title));
  }
  if (!books.some((b) => b.id === book.id)) books.push(fromBook(book, book.title));
  if (books.length < 2) return null;
  books.sort((a, b) => (a.year ?? "9999").localeCompare(b.year ?? "9999"));
  const mine = books.find((b) => b.id === book.id);
  if (mine) mine.position = position;
  return {
    id: `ol:${plain(best.name)}|${lastName(book.authors[0] ?? "")}`,
    name: best.name,
    source: "openlibrary",
    url: `https://openlibrary.org/search?q=${encodeURIComponent(`series:"${best.name}"`)}`,
    order: "published",
    books,
    fetchedAt: new Date().toISOString(),
  };
}

async function gather(book: Book): Promise<Series | null> {
  let wikidataFailed = false;
  try {
    const item = await findBookItem(book);
    const series = item ? await getSeries(item) : undefined;
    if (item && series) {
      const books = await membersFromWikidata(book, series, item);
      return {
        id: `wd:${series.id}`,
        name: series.name,
        source: "wikidata",
        url: `https://www.wikidata.org/wiki/${series.id}`,
        order: books.some((b) => b.position) ? "number" : "published",
        books,
        fetchedAt: new Date().toISOString(),
      };
    }
  } catch {
    wikidataFailed = true;
  }
  const fallback = await fromOpenLibrary(book).catch(() => undefined);
  if (fallback === undefined || (fallback === null && wikidataFailed)) throw new Error("No series source could be reached");
  return fallback;
}

/** The book's series, from what is kept when it is recent enough, otherwise looked up now (a few seconds). */
export async function loadSeries(book: Book, options: { refresh?: boolean } = {}): Promise<Series | null> {
  const kept = storedFor(book.id);
  if (kept && !options.refresh && Date.now() - Date.parse(kept.fetchedAt) < KEEP_MS) return kept.series;
  let running = pending.get(book.id);
  if (!running) {
    running = gather(book)
      .then((series) => {
        keep(book, series);
        return series;
      })
      // Nothing could be reached (no connection): keep what was there, and try again next time.
      .catch(() => kept?.series ?? null)
      .finally(() => pending.delete(book.id));
    pending.set(book.id, running);
  }
  return running;
}

// --- the series as the reader sees it ----------------------------------------

/** Finds a series book on the shelves by id, Open Library work, or title and author. */
export function shelfFinder(shelf: ShelfBook[], seriesName?: string) {
  return (member: Pick<SeriesBook, "id" | "title" | "otherTitle" | "authors">): ShelfBook | undefined =>
    shelf.find(
      (entry) =>
        (member.id && (entry.id === member.id || (member.id.startsWith("ol_") && entry.openLibraryKey === member.id.slice(3)))) ||
        ((sameTitle(entry.title, member.title, seriesName) || (member.otherTitle && sameTitle(entry.title, member.otherTitle, seriesName))) && sameAuthor(entry.authors, member.authors)),
    );
}

/** The series for one book's page, with what is on the owner's shelves. */
export function viewSeries(series: Series, book: Book, shelf: ShelfBook[] = listShelf()): SeriesView {
  const find = shelfFinder(shelf, series.name);
  const isThis = (member: SeriesBook) =>
    member.id === book.id ||
    Boolean(member.id?.startsWith("ol_") && member.id.slice(3) === book.openLibraryKey) ||
    ((sameTitle(member.title, book.title, series.name) || Boolean(member.otherTitle && sameTitle(member.otherTitle, book.title, series.name))) && sameAuthor(member.authors, book.authors));

  const books = series.books.map((member) => {
    const current = isThis(member);
    // This book's own shelf entry is under this book's id, whatever id the series found it under.
    const entry = current ? (shelf.find((s) => s.id === book.id) ?? find(member)) : find(member);
    return { ...member, current, status: entry?.shelf.status, next: false };
  });

  let nextLabel: string | undefined;
  if (series.order === "number") {
    const main = books.filter((b) => isWhole(b.position));
    const started = main.map((b, i) => (b.status === "read" || b.status === "reading" ? i : -1)).filter((i) => i >= 0);
    const from = started.length ? Math.max(...started) + 1 : 0;
    const next = main.slice(from).find((b) => b.status !== "read");
    if (next) {
      next.next = true;
      nextLabel = started.length ? "Read next" : "Start here";
    }
  }
  const mine = books.find((b) => b.current);
  return {
    id: series.id,
    name: series.name,
    source: series.source,
    url: series.url,
    order: series.order,
    total: series.order === "number" ? books.filter((b) => isWhole(b.position)).length : books.length,
    position: mine?.position,
    books,
    nextLabel,
  };
}

/** The series for a book's page when it is already known, for the phone's book screen. */
export function cachedSeriesView(book: Book): SeriesView | null {
  const series = cachedSeries(book.id);
  return series ? viewSeries(series, book) : null;
}

/**
 * For the home feed: in each series where the owner finished or is reading a book, the next book
 * not yet finished. "You finished book 2 of The Expanse; book 3 is Abaddon's Gate."
 *
 * Works from what is kept. Books on the shelves whose series was never looked up are looked up
 * now, at most `lookUp` of them per call (default 4, each given up after `timeoutMs`), so the
 * first call is a few seconds at worst and later ones read only the database.
 * Only series the source numbers count. The most recently read come first.
 */
export async function nextInSeries(options: { lookUp?: number; timeoutMs?: number } = {}): Promise<NextInSeries[]> {
  const { lookUp = 4, timeoutMs = 12_000 } = options;
  const shelf = listShelf();
  const started = shelf.filter((entry) => entry.shelf.status === "read" || entry.shelf.status === "reading");

  const missing = started.filter((entry) => storedFor(entry.id) === undefined).slice(0, lookUp);
  if (missing.length) {
    await Promise.all(
      missing.map((entry) =>
        Promise.race([loadSeries(entry).catch(() => null), new Promise((resolve) => setTimeout(resolve, timeoutMs))]),
      ),
    );
  }

  const results: { at: string; item: NextInSeries }[] = [];
  const done = new Set<string>();
  for (const entry of started) {
    const series = cachedSeries(entry.id);
    if (!series || series.order !== "number" || done.has(series.id)) continue;
    done.add(series.id);
    const find = shelfFinder(shelf, series.name);

    const main = series.books.filter((b) => isWhole(b.position));
    let last = -1;
    let lastEntry: ShelfBook | undefined;
    main.forEach((member, i) => {
      const onShelf = find(member);
      if (onShelf && (onShelf.shelf.status === "read" || onShelf.shelf.status === "reading")) {
        last = i;
        lastEntry = onShelf;
      }
    });
    if (last < 0 || !lastEntry) continue;
    const next = main.slice(last + 1).find((member) => find(member)?.shelf.status !== "read");
    // If the next book could not be found in the catalogue there is nothing to link to.
    if (!next?.id) continue;

    const before = main[last];
    const afterStatus = lastEntry.shelf.status === "read" ? "read" : "reading";
    const position = Number(next.position);
    const afterPosition = Number(before.position);
    results.push({
      at: lastEntry.shelf.progressAt ?? lastEntry.shelf.addedAt,
      item: {
        book: {
          id: next.id,
          title: next.title,
          authors: next.authors,
          coverUrl: next.coverUrl,
          published: next.year,
          categories: [],
          openLibraryKey: next.id.startsWith("ol_") ? next.id.slice(3) : undefined,
          ratings: next.ratings,
        },
        series: series.name,
        position,
        after: lastEntry.title,
        afterPosition,
        afterStatus,
        status: find(next)?.shelf.status,
        reason: `${afterStatus === "read" ? "You finished" : "You are reading"} book ${afterPosition} of ${series.name}; book ${position} is ${next.title}.`,
      },
    });
  }
  return results.sort((a, b) => b.at.localeCompare(a.at)).map((result) => result.item);
}
