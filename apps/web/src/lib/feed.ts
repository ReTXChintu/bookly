import crypto from "node:crypto";
import { listShelf, saveBook } from "./books";
import { db } from "./db";
import { bestRating, type BestRating } from "./ratings";
import { plain } from "./sources/apple-books";
import { subjectPage } from "./sources/open-library";
import type { Book, ShelfBook } from "./types";

/**
 * The endless "For you" feed. Candidates are the books Open Library's readers shelve most under
 * each genre's subjects (English editions), fetched a page at a time and kept in SQLite, so a
 * genre is only asked for its next page when the feed runs low; it goes deeper and deeper and so
 * never ends. Every page is ranked again from the reader's taste: genres and authors liked or
 * disliked, seeded from the shelves and moved by thumbs up and down. A cursor names a feed
 * session (kept here) that remembers what it has already shown.
 *
 * Thumbs are stored in the `feed_feedback` table the older suggestion rows use ("more" is up,
 * "hide" is down), so votes from either carry over to the other.
 */

export const FEED_GENRES = [
  "Fantasy",
  "Science fiction",
  "Mystery",
  "Thriller",
  "Romance",
  "Horror",
  "Classics",
  "Self-help",
  "Philosophy",
  "Biography",
  "Psychology",
  "Spirituality",
  "Historical fiction",
  "Young adult",
  "Mythology",
] as const;
export type FeedGenre = (typeof FEED_GENRES)[number];
export const FOR_YOU = "for-you";
export type FeedChoice = FeedGenre | typeof FOR_YOU;

export type Vote = "up" | "down";
export type FeedBook = Book & { bestRating: BestRating | null };
export type FeedItem = { book: FeedBook; reason: string; rating: BestRating | null; vote: Vote | null };
export type FeedPage = { items: FeedItem[]; nextCursor: string; divider?: string };

// Open Library's subject tags are loose (Harry Potter is tagged "science fiction"), so some
// queries leave out the tags that pull the wrong books in.
const SUBJECTS: Record<FeedGenre, string> = {
  Fantasy: 'subject:"fantasy"',
  "Science fiction": 'subject:"science fiction" -subject:"fantasy" -subject:"magic" -subject:"wizards"',
  Mystery: 'subject:"detective and mystery stories" -subject:"fantasy" -subject:"magic"',
  Thriller: '(subject:"thrillers" OR subject:"suspense fiction") -subject:"fantasy" -subject:"magic"',
  Romance: '(subject:"romance" OR subject:"love stories") -subject:"wizards" -subject:"magic"',
  Horror: '(subject:"horror tales" OR subject:"horror stories" OR subject:"horror fiction")',
  Classics: 'subject:"classic literature"',
  "Self-help": 'subject:"self-help"',
  Philosophy: '(subject:"philosophy" OR subject:"stoics") -subject:"fiction" -subject:"self-help" -subject:"success"',
  Biography: '(subject:"autobiography" OR subject:"memoir" OR subject:"biography") -subject:"fiction" -subject:"self-help"',
  Psychology: 'subject:"psychology" -subject:"fiction"',
  Spirituality: '(subject:"spirituality" OR subject:"spiritual life") -subject:"juvenile fiction"',
  "Historical fiction": 'subject:"historical fiction"',
  "Young adult": 'subject:"young adult fiction"',
  Mythology: 'subject:"mythology"',
};

/** Which genres a catalogue subject or category ("Fiction / Visionary & Metaphysical") points to. */
const MATCH: [FeedGenre, RegExp][] = [
  ["Fantasy", /\bfantasy|\bmagic\b|wizards|dragons|fairy tales|sorcer/i],
  ["Science fiction", /science fiction|space opera|dystopia|time travel|cyberpunk|robots|extraterrestrial/i],
  ["Mystery", /myster|detective|crime fiction|murder/i],
  ["Thriller", /thriller|suspense/i],
  ["Romance", /romance|love stories|romantic/i],
  ["Horror", /horror|ghost stories|vampire|zombie/i],
  ["Classics", /classic/i],
  ["Self-help", /self-help|self help|success|personal development|self-realization|self-actualization|motivation|happiness|habits/i],
  ["Philosophy", /philosoph|stoic|ethics|existential/i],
  ["Biography", /biograph|memoir/i],
  ["Psychology", /psycholog|neuroscien|addiction|mental health|behavio/i],
  ["Spirituality", /spiritual|religio|meditation|mystic|buddhis|alchem|metaphysical|visionary/i],
  ["Historical fiction", /historical fiction|history.*fiction|fiction.*histor/i],
  ["Young adult", /young adult|juvenile fiction|teen/i],
  ["Mythology", /mytholog|\bmyths?\b|legends|\bgods\b|hindu/i],
];

const PAGE_SIZE = 40;
const MAX_DEPTH = 50;
/** Open Library requests one feed page may make, at most. */
const FETCH_BUDGET = 3;
const PAGE_KEEP_MS = 21 * 86_400_000;
const SESSION_KEEP_MS = 3 * 86_400_000;
const NOT_A_BOOK = /\b(summary|study guide|workbook|analysis|sparknotes|cliffsnotes|teacher'?s guide|colou?ring book|journal|box(ed)? ?set|collection|companion|notebook|omnibus|books \d+ ?[-–] ?\d+)\b/i;
const NOT_ENGLISH = /\((french|spanish|german|italian|portuguese|dutch|russian|polish) edition\)|[^\u0000-\u024F\u1E00-\u1EFF\u2000-\u206F\u2190-\u21FF]/i;

export function isFeedGenre(value: unknown): value is FeedGenre {
  return FEED_GENRES.includes(value as FeedGenre);
}

/** "for-you", a genre's name in any case, or its slug ("science-fiction"). */
export function feedChoice(value: string | null | undefined): FeedChoice {
  if (!value) return FOR_YOU;
  const wanted = value.trim().toLowerCase().replace(/[-_]+/g, " ");
  return FEED_GENRES.find((genre) => genre.toLowerCase() === wanted || genre.toLowerCase().replace(/-/g, " ") === wanted) ?? FOR_YOU;
}

export function genresFromSubjects(subjects: string[]): FeedGenre[] {
  const found = new Set<FeedGenre>();
  for (const subject of subjects) for (const [genre, test] of MATCH) if (test.test(subject)) found.add(genre);
  return [...found];
}

// --- storage ------------------------------------------------------------------------------

type StoredPage = { books: Book[]; raw: number };
type Holder = {
  booklyFeedTables?: boolean;
  booklyFeedPages?: Map<string, { page: number; genre: FeedGenre; fetchedAt: string; books: Book[]; raw: number }>;
  booklyFeedPool?: { version: number; pool: Map<string, Candidate> };
  booklyFeedVersion?: number;
  booklyFeedPruned?: number;
};
const holder = globalThis as unknown as Holder;

function tables() {
  if (!holder.booklyFeedTables) {
    db().exec(`
      CREATE TABLE IF NOT EXISTS feed_pages (
        genre      TEXT NOT NULL,
        page       INTEGER NOT NULL,
        body       TEXT NOT NULL,
        fetched_at TEXT NOT NULL,
        PRIMARY KEY (genre, page)
      );
      CREATE TABLE IF NOT EXISTS feed_sessions (
        id         TEXT PRIMARY KEY,
        body       TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);
    holder.booklyFeedTables = true;
  }
  return db();
}

function prune() {
  const now = Date.now();
  if (holder.booklyFeedPruned && now - holder.booklyFeedPruned < 3_600_000) return;
  holder.booklyFeedPruned = now;
  const conn = tables();
  conn.prepare("DELETE FROM feed_sessions WHERE updated_at < ?").run(new Date(now - SESSION_KEEP_MS).toISOString());
  const stale = conn.prepare("DELETE FROM feed_pages WHERE fetched_at < ?").run(new Date(now - PAGE_KEEP_MS).toISOString());
  if (stale.changes) holder.booklyFeedPages = undefined; // read again without them
}

function pages() {
  if (!holder.booklyFeedPages) {
    const map: NonNullable<Holder["booklyFeedPages"]> = new Map();
    const rows = tables().prepare("SELECT genre, page, body, fetched_at AS fetchedAt FROM feed_pages").all() as {
      genre: string;
      page: number;
      body: string;
      fetchedAt: string;
    }[];
    for (const row of rows) {
      if (!isFeedGenre(row.genre)) continue;
      const body = JSON.parse(row.body) as StoredPage;
      map.set(`${row.genre}:${row.page}`, { genre: row.genre, page: row.page, fetchedAt: row.fetchedAt, books: body.books, raw: body.raw });
    }
    holder.booklyFeedPages = map;
    holder.booklyFeedVersion = (holder.booklyFeedVersion ?? 0) + 1;
  }
  return holder.booklyFeedPages;
}

function depth(genre: FeedGenre): number {
  let deepest = 0;
  for (const page of pages().values()) if (page.genre === genre && page.page > deepest) deepest = page.page;
  return deepest;
}

/** Open Library has nothing more under the genre (or the feed has gone as deep as it goes). */
function dry(genre: FeedGenre): boolean {
  const deepest = depth(genre);
  if (deepest >= MAX_DEPTH) return true;
  const last = pages().get(`${genre}:${deepest}`);
  return Boolean(last && last.raw < PAGE_SIZE / 4);
}

const LATIN = /^[\u0000-\u024F\u1E00-\u1EFF\u2000-\u206F]+$/;

/** A book worth showing, with its authors as English readers know them (Open Library sometimes lists "Фёдор Достоевский" first). */
function usable(book: Book): Book | undefined {
  const authors = book.authors.filter((author) => LATIN.test(author));
  if (!book.coverUrl || authors.length === 0 || NOT_A_BOOK.test(book.title) || NOT_ENGLISH.test(book.title)) return undefined;
  return { ...book, authors };
}

async function fetchPage(genre: FeedGenre, page: number): Promise<boolean> {
  try {
    const { books } = await subjectPage(SUBJECTS[genre], page, PAGE_SIZE);
    const kept = books.map(usable).filter((book) => book !== undefined);
    const fetchedAt = new Date().toISOString();
    tables()
      .prepare(
        `INSERT INTO feed_pages (genre, page, body, fetched_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(genre, page) DO UPDATE SET body = excluded.body, fetched_at = excluded.fetched_at`,
      )
      .run(genre, page, JSON.stringify({ books: kept, raw: books.length } satisfies StoredPage), fetchedAt);
    pages().set(`${genre}:${page}`, { genre, page, fetchedAt, books: kept, raw: books.length });
    holder.booklyFeedVersion = (holder.booklyFeedVersion ?? 0) + 1;
    return kept.length > 0;
  } catch {
    return false; // offline or Open Library is slow: the feed carries on with what it has
  }
}

// --- the candidate pool -------------------------------------------------------------------

type Candidate = {
  book: Book;
  genres: FeedGenre[];
  /** How near the top of Open Library's "most read" its best list had it, 0 to 1.5. */
  pop: number;
  author: string;
};

const matchKey = (book: Book) => `${plain(book.title)}|${plain(book.authors[0] ?? "").split(" ").pop() ?? ""}`;

/** Every book fetched so far, once each, with every genre it was found under. */
function pool(): Map<string, Candidate> {
  const all = pages();
  const version = holder.booklyFeedVersion ?? 0;
  if (holder.booklyFeedPool?.version === version) return holder.booklyFeedPool.pool;
  const byId = new Map<string, Candidate>();
  const byKey = new Map<string, Candidate>();
  for (const page of all.values()) {
    page.books.forEach((book, i) => {
      const rank = (page.page - 1) * PAGE_SIZE + i;
      const pop = 1.5 / (1 + rank / 60);
      const known = byId.get(book.id) ?? byKey.get(matchKey(book));
      if (known) {
        if (!known.genres.includes(page.genre)) known.genres.push(page.genre);
        known.pop = Math.max(known.pop, pop);
        return;
      }
      const genres = [page.genre, ...genresFromSubjects(book.categories).filter((g) => g !== page.genre)];
      const candidate: Candidate = { book, genres, pop, author: plain(book.authors[0] ?? "") };
      byId.set(book.id, candidate);
      byKey.set(matchKey(book), candidate);
    });
  }
  holder.booklyFeedPool = { version, pool: byId };
  return byId;
}

// --- the reader's taste ----------------------------------------------------------------------

type Like = { id: string; title: string; author: string; genres: FeedGenre[] };
type Taste = {
  genres: Map<FeedGenre, number>;
  authors: Map<string, number>;
  /** Shelf authors this reader likes, by their plain name, with the name as written. */
  shelfAuthors: Map<string, string>;
  shelved: Set<string>;
  shelvedTitles: Set<string>;
  votes: Map<string, Vote>;
  /** Thumbs up, the most recent first. */
  likes: Like[];
  reading: { title: string; author: string; genres: FeedGenre[] }[];
};

type BookRow = { id: string; title: string; authors: string; categories: string };

function storedBooks(ids: string[]): Map<string, BookRow> {
  if (ids.length === 0) return new Map();
  const rows = db()
    .prepare(`SELECT id, title, authors, categories FROM books WHERE id IN (${ids.map(() => "?").join(",")})`)
    .all(...ids) as BookRow[];
  return new Map(rows.map((row) => [row.id, row]));
}

function genresOfBook(book: Pick<Book, "id" | "categories">): FeedGenre[] {
  const candidate = pool().get(book.id);
  const mapped = genresFromSubjects(book.categories);
  return candidate ? [...new Set([...candidate.genres, ...mapped])] : mapped;
}

const add = <K>(map: Map<K, number>, key: K, value: number) => map.set(key, Math.round(((map.get(key) ?? 0) + value) * 100) / 100);

/** How much a shelf book says about this reader's taste: [genre weight, author weight]. */
function shelfWeight(book: ShelfBook): [number, number] {
  const rating = book.shelf.myRating;
  if (rating && rating <= 2) return [-1, -2];
  if (book.shelf.status === "reading") return [2, 2];
  if (book.shelf.status === "read") return rating && rating >= 4 ? [2, 2] : [1, 1];
  if (book.shelf.status === "want") return [1, 1];
  return [0.5, 0.5];
}

export function loadTaste(shelf: ShelfBook[] = listShelf()): Taste {
  const genres = new Map<FeedGenre, number>();
  const authors = new Map<string, number>();
  const shelfAuthors = new Map<string, string>();
  const reading: Taste["reading"] = [];
  for (const book of shelf) {
    const [g, a] = shelfWeight(book);
    const bookGenres = genresOfBook(book);
    for (const genre of bookGenres) add(genres, genre, g);
    const author = book.authors[0];
    if (author) {
      add(authors, plain(author), a);
      if (a > 0) shelfAuthors.set(plain(author), author);
    }
    if (book.shelf.status === "reading") reading.push({ title: book.title, author: plain(author ?? ""), genres: bookGenres });
  }
  // A big Play Books library should not drown out what the reader does here.
  for (const [genre, value] of genres) genres.set(genre, Math.max(-4, Math.min(5, value)));
  for (const [author, value] of authors) authors.set(author, Math.max(-4, Math.min(4, value)));

  const rows = db().prepare("SELECT book_id AS id, kind, author FROM feed_feedback ORDER BY created_at DESC").all() as {
    id: string;
    kind: string;
    author: string | null;
  }[];
  const known = storedBooks(rows.map((row) => row.id));
  const votes = new Map<string, Vote>();
  const likes: Like[] = [];
  for (const row of rows) {
    const vote: Vote = row.kind === "more" ? "up" : "down";
    votes.set(row.id, vote);
    const stored = known.get(row.id);
    const candidate = pool().get(row.id);
    const voteGenres = candidate ? candidate.genres : stored ? genresFromSubjects(JSON.parse(stored.categories) as string[]) : [];
    const author = row.author ?? candidate?.author ?? (stored ? plain((JSON.parse(stored.authors) as string[])[0] ?? "") : "");
    for (const genre of voteGenres) add(genres, genre, vote === "up" ? 2 : -1.5);
    if (author) add(authors, author, vote === "up" ? 3 : -4);
    if (vote === "up") likes.push({ id: row.id, title: stored?.title ?? candidate?.book.title ?? "a book you liked", author, genres: voteGenres });
  }

  return {
    genres,
    authors,
    shelfAuthors,
    shelved: new Set(shelf.map((book) => book.id)),
    shelvedTitles: new Set(shelf.map((book) => plain(book.title))),
    votes,
    likes,
    reading,
  };
}

/** The genres the reader likes most, for the "Tuned to your taste" chips. */
export function likedGenres(taste: Taste = loadTaste()): FeedGenre[] {
  return [...taste.genres]
    .filter(([, value]) => value > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([genre]) => genre);
}

// --- ranking -----------------------------------------------------------------------------------

function jitter(id: string): number {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return ((hash % 1000) / 1000) * 0.8;
}

function quality(book: Book): number {
  const rating = book.ratings.openlibrary ?? book.ratings.google;
  return rating?.count ? rating.average * Math.log10(rating.count + 1) * 0.6 : 0;
}

function score(candidate: Candidate, taste: Taste): number {
  const genreSum = candidate.genres.reduce((sum, genre) => sum + (taste.genres.get(genre) ?? 0), 0);
  return genreSum / Math.sqrt(Math.max(1, candidate.genres.length)) + (taste.authors.get(candidate.author) ?? 0) + quality(candidate.book) + candidate.pop + jitter(candidate.book.id);
}

/** The genre a book is shown under: the chosen one, else the one the reader likes most. */
function mainGenre(candidate: Candidate, taste: Taste, choice: FeedChoice): FeedGenre | undefined {
  if (choice !== FOR_YOU && candidate.genres.includes(choice)) return choice;
  return [...candidate.genres].sort((a, b) => (taste.genres.get(b) ?? 0) - (taste.genres.get(a) ?? 0))[0];
}

/** At most this many books on one page share a "because" reason; the rest say something else that is true of them. */
const SAME_REASON = 3;

/**
 * Why a book is in the feed. `used` counts the reasons already given on the page, so a page reads
 * "Because you liked Dune" a few times, not twelve.
 */
function reasonFor(candidate: Candidate, taste: Taste, choice: FeedChoice, used: Map<string, number>): string {
  const reasons: string[] = [];
  for (const like of taste.likes) {
    if (like.id === candidate.book.id) continue;
    const shared = like.genres.filter((genre) => candidate.genres.includes(genre)).length;
    if ((like.author && like.author === candidate.author) || shared >= Math.min(2, like.genres.length)) reasons.push(`Because you liked ${like.title}`);
  }
  const author = taste.shelfAuthors.get(candidate.author);
  if (author && (taste.authors.get(candidate.author) ?? 0) > 0) reasons.push(`More from ${candidate.book.authors[0] ?? author}`);
  for (const book of taste.reading) {
    if (book.author === candidate.author || book.genres.some((genre) => candidate.genres.includes(genre))) reasons.push(`Because you’re reading ${book.title}`);
  }
  const genre = mainGenre(candidate, taste, choice) ?? "books";
  const rating = candidate.book.ratings.openlibrary;
  if (rating && rating.average >= 4.2 && rating.count >= 25) reasons.push(`Highly rated in ${genre}`);
  const reason = reasons.find((text) => (used.get(text) ?? 0) < SAME_REASON) ?? `Popular in ${genre}`;
  used.set(reason, (used.get(reason) ?? 0) + 1);
  return reason;
}

/** The next `limit` books from the eligible ones: the best scores, with no author or genre piling up. */
function choose(eligible: Candidate[], limit: number, taste: Taste, choice: FeedChoice): Candidate[] {
  const ranked = eligible
    .map((candidate) => ({ candidate, score: score(candidate, taste) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit * 6);
  const chosen: Candidate[] = [];
  const perAuthor = new Map<string, number>();
  const perGenre = new Map<string, number>();
  while (chosen.length < limit && ranked.length) {
    let best = 0;
    let bestValue = -Infinity;
    ranked.forEach((entry, i) => {
      const genre = mainGenre(entry.candidate, taste, choice) ?? "";
      const value = entry.score - (perAuthor.get(entry.candidate.author) ?? 0) * 3 - (choice === FOR_YOU ? (perGenre.get(genre) ?? 0) * 0.6 : 0);
      if (value > bestValue) {
        bestValue = value;
        best = i;
      }
    });
    const [{ candidate }] = ranked.splice(best, 1);
    chosen.push(candidate);
    perAuthor.set(candidate.author, (perAuthor.get(candidate.author) ?? 0) + 1);
    const genre = mainGenre(candidate, taste, choice) ?? "";
    perGenre.set(genre, (perGenre.get(genre) ?? 0) + 1);
  }
  return chosen;
}

// --- sessions and cursors ----------------------------------------------------------------------

type Session = {
  id: string;
  choice: FeedChoice;
  /** "genre": only the chosen genre; "all": the whole feed (also after "Beyond <genre>"). */
  phase: "genre" | "all";
  round: number;
  /** Shown in this round. */
  served: string[];
  /** The number of the next page. */
  n: number;
  /** The last pages sent, so a retried request gets the same answer. */
  memo: { n: number; page: FeedPage }[];
};

function encodeCursor(id: string, n: number): string {
  return Buffer.from(JSON.stringify({ s: id, n })).toString("base64url");
}

function decodeCursor(cursor: string): { s: string; n: number } | undefined {
  try {
    const value = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as { s?: unknown; n?: unknown };
    return typeof value.s === "string" && typeof value.n === "number" ? { s: value.s, n: value.n } : undefined;
  } catch {
    return undefined;
  }
}

function loadSession(id: string): Session | undefined {
  const row = tables().prepare("SELECT body FROM feed_sessions WHERE id = ?").get(id) as { body: string } | undefined;
  return row ? (JSON.parse(row.body) as Session) : undefined;
}

function saveSession(session: Session): void {
  tables()
    .prepare(
      `INSERT INTO feed_sessions (id, body, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at`,
    )
    .run(session.id, JSON.stringify(session), new Date().toISOString());
}

function newSession(choice: FeedChoice): Session {
  return { id: crypto.randomBytes(9).toString("base64url"), choice, phase: choice === FOR_YOU ? "all" : "genre", round: 1, served: [], n: 0, memo: [] };
}

function eligible(session: Session, taste: Taste): Candidate[] {
  const served = new Set(session.served);
  const out: Candidate[] = [];
  for (const candidate of pool().values()) {
    const id = candidate.book.id;
    if (served.has(id) || taste.shelved.has(id) || taste.votes.has(id) || taste.shelvedTitles.has(plain(candidate.book.title))) continue;
    if (session.phase === "genre" && session.choice !== FOR_YOU && !candidate.genres.includes(session.choice)) continue;
    out.push(candidate);
  }
  return out;
}

/** Fetch the next page of the genres the feed needs most. Returns how many requests were made. */
async function deepen(session: Session, taste: Taste, budget: number): Promise<number> {
  let picks: FeedGenre[];
  if (session.phase === "genre" && session.choice !== FOR_YOU) {
    picks = dry(session.choice) ? [] : [session.choice];
  } else {
    const open = FEED_GENRES.filter((genre) => !dry(genre));
    // Liked genres first, less so the deeper they already go; one least-explored genre for variety.
    const byNeed = [...open].sort((a, b) => (taste.genres.get(b) ?? 0) + 1 - 0.9 * depth(b) - ((taste.genres.get(a) ?? 0) + 1 - 0.9 * depth(a)));
    picks = byNeed.slice(0, Math.max(0, budget - 1));
    const explore = open.filter((genre) => !picks.includes(genre)).sort((a, b) => depth(a) - depth(b) || ((FEED_GENRES.indexOf(a) + session.n) % 15) - ((FEED_GENRES.indexOf(b) + session.n) % 15))[0];
    if (explore && picks.length < budget) picks.push(explore);
  }
  picks = picks.slice(0, budget);
  await Promise.all(picks.map((genre) => fetchPage(genre, depth(genre) + 1)));
  return picks.length;
}

function toItem(candidate: Candidate, reason: string, taste: Taste): FeedItem {
  const rating = bestRating(candidate.book, null);
  return { book: { ...candidate.book, bestRating: rating }, reason, rating, vote: taste.votes.get(candidate.book.id) ?? null };
}

/**
 * A page of the feed. Without a cursor a new feed starts (12 books by default); with one, the
 * next page of that feed (8 by default). `nextCursor` is never empty: when Open Library has no
 * more for a genre the feed carries on "Beyond" it, and when everything has been shown it starts
 * a new round of the books not voted on yet, ranked again.
 */
export async function feedPage(options: { choice: FeedChoice; cursor?: string | null; limit?: number }): Promise<FeedPage> {
  prune();
  const decoded = options.cursor ? decodeCursor(options.cursor) : undefined;
  let session = decoded ? loadSession(decoded.s) : undefined;
  if (session && session.choice !== options.choice) session = undefined;
  if (session && decoded) {
    const kept = session.memo.find((entry) => entry.n === decoded.n);
    if (kept) return kept.page;
  }
  session ??= newSession(options.choice);
  const first = session.n === 0;
  const limit = Math.max(1, Math.min(40, options.limit ?? (first ? 12 : 8)));

  const taste = loadTaste();
  let budget = FETCH_BUDGET;
  let divider: string | undefined;
  let chosen: Candidate[] = [];
  for (let guard = 0; guard < 8; guard++) {
    let open = eligible(session, taste);
    // Running low: go a page deeper first, so there is still a choice to rank.
    if (open.length < limit * 3 && budget > 0) {
      budget -= await deepen(session, taste, budget);
      open = eligible(session, taste);
    }
    if (open.length > 0) {
      chosen = choose(open, limit, taste, session.choice);
      break;
    }
    if (session.phase === "genre") {
      divider = `Beyond ${session.choice}`;
      session.phase = "all";
      continue;
    }
    if (session.served.length > 0) {
      divider = "Worth a second look";
      session.round += 1;
      session.served = [];
      session.phase = session.choice === FOR_YOU ? "all" : "genre";
      continue;
    }
    break; // nothing fetched yet and Open Library cannot be reached: an empty page, the cursor still works
  }

  const used = new Map<string, number>();
  const items = chosen.map((candidate) => toItem(candidate, reasonFor(candidate, taste, session.choice, used), taste));
  // Kept in the catalogue so opening one from the feed does not have to look it up again.
  for (const candidate of chosen) saveBook(candidate.book, false);
  session.served.push(...chosen.map((candidate) => candidate.book.id));
  const n = session.n;
  session.n = n + 1;
  const page: FeedPage = { items, nextCursor: encodeCursor(session.id, n + 1), ...(divider ? { divider } : {}) };
  session.memo = [...session.memo.filter((entry) => entry.n >= n - 1), { n, page }];
  saveSession(session);
  return page;
}

// --- votes -------------------------------------------------------------------------------------------

function authorOf(bookId: string): string | null {
  const candidate = pool().get(bookId);
  if (candidate) return candidate.author || null;
  const stored = storedBooks([bookId]).get(bookId);
  const author = stored ? (JSON.parse(stored.authors) as string[])[0] : undefined;
  return author ? plain(author) : null;
}

/** Thumbs up ("more like this"), thumbs down ("not for me": hidden from now on), or `null` to take a vote back. */
export function vote(bookId: string, value: Vote | null): void {
  if (value === null) {
    db().prepare("DELETE FROM feed_feedback WHERE book_id = ?").run(bookId);
    return;
  }
  db()
    .prepare(
      `INSERT INTO feed_feedback (book_id, kind, author, created_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(book_id) DO UPDATE SET kind = excluded.kind, author = excluded.author, created_at = excluded.created_at`,
    )
    .run(bookId, value === "up" ? "more" : "hide", authorOf(bookId), new Date().toISOString());
}

/**
 * Right after a thumbs up: up to three books that share the liked book's author or genres, taken
 * from what the feed has found but not shown yet (they are then counted as shown).
 */
export function becauseYouLiked(bookId: string, cursor: string | null | undefined): FeedItem[] {
  const decoded = cursor ? decodeCursor(cursor) : undefined;
  const session = decoded ? loadSession(decoded.s) : undefined;
  if (!session) return [];
  const liked = pool().get(bookId);
  const stored = liked ? undefined : storedBooks([bookId]).get(bookId);
  const likedGenresOf = liked?.genres ?? (stored ? genresFromSubjects(JSON.parse(stored.categories) as string[]) : []);
  const likedAuthor = liked?.author ?? authorOf(bookId) ?? "";
  const likedAuthorName = liked?.book.authors[0] ?? (stored ? (JSON.parse(stored.authors) as string[])[0] : undefined) ?? likedAuthor;
  const taste = loadTaste();
  const shares = (candidate: Candidate) => candidate.genres.filter((genre) => likedGenresOf.includes(genre));
  const picks = eligible({ ...session, phase: "all" }, taste)
    .filter((candidate) => candidate.book.id !== bookId && ((likedAuthor && candidate.author === likedAuthor) || shares(candidate).length > 0))
    .map((candidate) => ({ candidate, value: score(candidate, taste) + (candidate.author === likedAuthor ? 4 : 0) + shares(candidate).length * 0.5 }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 3)
    .map(({ candidate }) => candidate);
  if (picks.length === 0) return [];
  session.served.push(...picks.map((candidate) => candidate.book.id));
  saveSession(session);
  for (const candidate of picks) saveBook(candidate.book, false);
  return picks.map((candidate) =>
    toItem(candidate, candidate.author === likedAuthor ? `Also by ${likedAuthorName}` : `Also ${shares(candidate).slice(0, 2).join(" · ").toLowerCase()}`, taste),
  );
}
