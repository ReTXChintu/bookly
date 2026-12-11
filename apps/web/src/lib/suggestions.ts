import { listShelf, loadBook, saveBook } from "./books";
import { db } from "./db";
import { nextInSeries } from "./series";
import { plain } from "./sources/apple-books";
import { findOnOpenLibrary, getTrending, getWorkTaste, mostRead } from "./sources/open-library";
import type { Book, ShelfBook } from "./types";

/**
 * The home feed: books this reader might like, worked out from what is on
 * their shelves. For each of the books that say most about their taste it
 * looks up what the book is about and who wrote it (Open Library, free, no
 * key), finds the works readers shelve most under the same subjects and by
 * the same author, and ranks them. A list of what readers everywhere picked
 * up this week comes last, so the feed is never empty.
 *
 * The reader trains it: "More like this" makes a book a seed of its own,
 * "Not interested" keeps a book out (and, after a few from one author, that
 * author too). Genre rows and "Similar books" on a book page use the same
 * matching.
 */
export type SuggestionGroup = {
  title: string;
  /** One line on why these are here: "Also about self-realization and fables, or by Paulo Coelho". */
  reason?: string;
  /** The book these follow from; absent for the popular list and genre rows. */
  becauseOf?: string;
  /** "series": the next books in series being read. They may be on Want to read, and stay. */
  kind?: "series";
  books: Book[];
};

export type Suggestions = { groups: SuggestionGroup[]; builtAt: string };

export type FeedbackKind = "hide" | "more";

/** Genres the feed can be narrowed to, each an Open Library subject query. */
// Open Library's subject tags are loose (Harry Potter is tagged "science fiction"), so most
// queries leave out the tags that pull the wrong books in.
export const GENRES = [
  { id: "fantasy", label: "Fantasy", query: 'subject:"fantasy"' },
  { id: "science-fiction", label: "Science fiction", query: 'subject:"science fiction" -subject:"fantasy" -subject:"magic" -subject:"wizards"' },
  { id: "mystery", label: "Mystery & thriller", query: '(subject:"detective and mystery stories" OR subject:"thrillers") -subject:"fantasy" -subject:"magic"' },
  { id: "romance", label: "Romance", query: 'subject:"romance" -subject:"wizards"' },
  { id: "horror", label: "Horror", query: '(subject:"horror tales" OR subject:"horror stories" OR subject:"horror fiction")' },
  { id: "classics", label: "Classics", query: 'subject:"classic literature"' },
  { id: "self-help", label: "Self-help", query: 'subject:"self-help"' },
  { id: "philosophy", label: "Philosophy", query: '(subject:"philosophy" OR subject:"stoics") -subject:"fiction" -subject:"self-help" -subject:"success"' },
  { id: "biography", label: "Biography & memoir", query: '(subject:"autobiography" OR subject:"memoir" OR subject:"biography") -subject:"fiction" -subject:"self-help"' },
  { id: "science", label: "Popular science", query: 'subject:"popular science"' },
  { id: "young-adult", label: "Young adult", query: 'subject:"young adult fiction"' },
] as const;
export type GenreId = (typeof GENRES)[number]["id"];

export function isGenre(value: unknown): value is GenreId {
  return GENRES.some((genre) => genre.id === value);
}

const KEEP_MS = 24 * 3_600_000;
const SIMILAR_KEEP_MS = 7 * 24 * 3_600_000;
const SEEDS = 4;
const MORE_SEEDS = 2;
const PER_GROUP = 12;
/** Hidden books by one author before that author is left out altogether. */
const AUTHOR_HIDE_LIMIT = 2;
// Open Library subjects are a mix of real topics and catalogue noise.
const NOISE = /translation|language|edition|bestseller|large type|reading material|accessible book|protected daisy|in library|comic|graphic novel|general|literary|^fiction|fiction$|literature|juvenile|award|open library|staff pick|long now|novela|reading level|\d/i;
const NOT_A_BOOK = /\b(summary|study guide|workbook|analysis|sparknotes|cliffsnotes|teacher'?s guide|colou?ring book|journal|box(ed)? ?set|collection|companion|notebook|omnibus|books \d+ ?[-–] ?\d+)\b/i;
// Editions in other languages slip through Open Library's English filter now and then.
const NOT_ENGLISH = /\((french|spanish|german|italian|portuguese|dutch|russian|polish) edition\)|[^\u0000-\u024F\u1E00-\u1EFF\u2000-\u206F\u2190-\u21FF]/i;

// --- feedback --------------------------------------------------------------------

type FeedbackRow = { book_id: string; kind: FeedbackKind; author: string | null; created_at: string };

function feedbackRows(): FeedbackRow[] {
  return db().prepare("SELECT book_id, kind, author, created_at FROM feed_feedback ORDER BY created_at DESC").all() as FeedbackRow[];
}

/** "Not interested" or "More like this" on a book; `undefined` takes it back. */
export async function setFeedback(bookId: string, kind: FeedbackKind | undefined): Promise<void> {
  if (!kind) {
    db().prepare("DELETE FROM feed_feedback WHERE book_id = ?").run(bookId);
    return;
  }
  const book = await loadBook(bookId);
  db()
    .prepare(
      `INSERT INTO feed_feedback (book_id, kind, author, created_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(book_id) DO UPDATE SET kind = excluded.kind, author = excluded.author, created_at = excluded.created_at`,
    )
    .run(bookId, kind, book?.authors[0] ? plain(book.authors[0]) : null, new Date().toISOString());
  // Worked out now, behind the page, so the next visit already reflects it.
  void getSuggestions().catch(() => undefined);
}

/** Show every hidden book again. */
export function clearHidden(): void {
  db().prepare("DELETE FROM feed_feedback WHERE kind = 'hide'").run();
}

export function hiddenCount(): number {
  return (db().prepare("SELECT COUNT(*) AS n FROM feed_feedback WHERE kind = 'hide'").get() as { n: number }).n;
}

/** What the reader said about a book, for showing the buttons in their current state. */
export function feedbackFor(bookIds: string[]): Record<string, FeedbackKind> {
  const wanted = new Set(bookIds);
  return Object.fromEntries(feedbackRows().filter((row) => wanted.has(row.book_id)).map((row) => [row.book_id, row.kind]));
}

/**
 * Every known book of the series the reader has on their shelves. Suggesting book 5 to someone
 * reading book 2 gives the story away; the "Next in your series" row covers what comes next.
 * Uses the series cache (lib/series.ts); empty until series have been looked up.
 */
function booksInSeriesOf(shelf: ShelfBook[]): Set<string> {
  if (shelf.length === 0) return new Set();
  try {
    const marks = shelf.map(() => "?").join(",");
    const rows = db()
      .prepare(`SELECT b.book_id FROM series_books b WHERE b.series_id IN (SELECT series_id FROM series_books WHERE book_id IN (${marks}))`)
      .all(...shelf.map((book) => book.id)) as { book_id: string }[];
    return new Set(rows.map((row) => row.book_id));
  } catch {
    return new Set(); // the series tables are made on first use of lib/series.ts
  }
}

/** The test every suggested book must pass: not shelved, not hidden, not a study guide, has a cover. */
function filterFor(shelf: ShelfBook[], rows: FeedbackRow[]) {
  const shelved = new Set(shelf.map((book) => book.id));
  const titles = new Set(shelf.map((book) => plain(book.title)));
  const hidden = new Set(rows.filter((row) => row.kind === "hide").map((row) => row.book_id));
  const perAuthor = new Map<string, number>();
  for (const row of rows) if (row.kind === "hide" && row.author) perAuthor.set(row.author, (perAuthor.get(row.author) ?? 0) + 1);
  const blockedAuthors = new Set([...perAuthor].filter(([, n]) => n >= AUTHOR_HIDE_LIMIT).map(([author]) => author));
  const inStartedSeries = booksInSeriesOf(shelf);
  return (book: Book) =>
    !shelved.has(book.id) &&
    !inStartedSeries.has(book.id) &&
    !hidden.has(book.id) &&
    !titles.has(plain(book.title)) &&
    !NOT_A_BOOK.test(book.title) &&
    !NOT_ENGLISH.test(book.title) &&
    Boolean(book.coverUrl) &&
    !(book.authors[0] && blockedAuthors.has(plain(book.authors[0])));
}

// --- what a book is like ------------------------------------------------------------

/** The few subjects that describe a book, out of the dozens a catalogue record carries. */
function tellingSubjects(subjects: string[]): string[] {
  const picked: string[] = [];
  for (const subject of subjects) {
    const clean = subject.trim();
    if (!/^[A-Za-z][A-Za-z '&-]{3,38}$/.test(clean) || clean.split(" ").length > 3 || NOISE.test(clean) || clean === clean.toUpperCase()) continue;
    if (!picked.some((have) => have.toLowerCase() === clean.toLowerCase())) picked.push(clean);
    if (picked.length === 4) break;
  }
  return picked;
}

type Ranked = { book: Book; score: number; author: boolean };
type Likeness = { subjects: string[]; author?: string; ranked: Ranked[] };

/**
 * Books like `book`: the most-read works under its narrowest subjects and by its author, each
 * scored for every list it is on, more the nearer the top. Kept for a week per book, so the feed
 * and the "Similar books" row share the lookups.
 */
async function likeness(book: Book): Promise<Likeness | undefined> {
  const kept = db().prepare("SELECT body, fetched_at AS fetchedAt FROM similar WHERE book_id = ?").get(book.id) as
    | { body: string; fetchedAt: string }
    | undefined;
  if (kept && Date.now() - Date.parse(kept.fetchedAt) < SIMILAR_KEEP_MS) return JSON.parse(kept.body) as Likeness;

  const workId = book.openLibraryKey ?? (await findOnOpenLibrary(book).catch(() => undefined))?.openLibraryKey;
  const taste = workId ? await getWorkTaste(workId).catch(() => undefined) : undefined;
  if (!taste) return kept ? (JSON.parse(kept.body) as Likeness) : undefined;
  const subjects = tellingSubjects(taste.subjects);
  const none = { books: [] as Book[], found: 0 };
  const [byAuthor, ...bySubject] = await Promise.all([
    taste.authorKeys[0] ? mostRead(`author_key:${taste.authorKeys[0]}`, 10).catch(() => none) : Promise.resolve(none),
    ...subjects.map((subject) => mostRead(`subject:"${subject}"`, 14).catch(() => none)),
  ]);
  // A subject shared by few works ("alchemists") says more than a broad one ("voyages and
  // travels"), and the author's own books count a little extra.
  const scores = new Map<string, Ranked>();
  const add = (books: Book[], factor: number, author: boolean) =>
    books.forEach((found, rank) => {
      if (found.id === book.id || plain(found.title) === plain(book.title)) return;
      const entry = scores.get(found.id) ?? { book: found, score: 0, author };
      entry.score += factor * (1 - (rank / books.length) * 0.6);
      scores.set(found.id, entry);
    });
  add(byAuthor.books, 1.3, true);
  const told = subjects.map((subject, i) => ({ subject, ...bySubject[i] })).filter((entry) => entry.books.length > 0);
  told.forEach((entry) => add(entry.books, 2 / Math.log10(entry.found + 10), false));
  const result: Likeness = {
    // Narrowest first, for the "why" line.
    subjects: told.sort((a, b) => a.found - b.found).map((entry) => entry.subject),
    author: taste.authorNames[0],
    ranked: [...scores.values()].sort((a, b) => b.score - a.score).slice(0, 40),
  };
  db()
    .prepare("INSERT INTO similar (book_id, body, fetched_at) VALUES (?, ?, ?) ON CONFLICT(book_id) DO UPDATE SET body = excluded.body, fetched_at = excluded.fetched_at")
    .run(book.id, JSON.stringify(result), new Date().toISOString());
  return result;
}

/** Pick up to PER_GROUP books from a ranked list, at most four by the seed's own author. */
function pick(ranked: Ranked[], usable: (book: Book) => boolean, taken: Set<string>): { books: Book[]; fromAuthor: number } {
  const books: Book[] = [];
  let fromAuthor = 0;
  for (const candidate of ranked) {
    if (taken.has(candidate.book.id) || !usable(candidate.book) || (candidate.author && fromAuthor >= 4)) continue;
    if (candidate.author) fromAuthor += 1;
    books.push(candidate.book);
    taken.add(candidate.book.id);
    if (books.length === PER_GROUP) break;
  }
  return { books, fromAuthor };
}

function list(words: string[]): string {
  return words.length < 2 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

function reasonLine(found: Likeness, fromAuthor: number): string {
  const about = found.subjects.length ? `Also about ${list(found.subjects.slice(0, 3).map((s) => s.toLowerCase()))}` : "";
  const by = found.author && fromAuthor ? `by ${found.author}` : "";
  return [about, by].filter(Boolean).join(", or ");
}

/** "Similar books" on a book page: books like this one that are not already on the shelves or hidden. */
export async function similarBooks(book: Book): Promise<Book[]> {
  const found = await likeness(book);
  if (!found) return [];
  const usable = filterFor(listShelf(), feedbackRows());
  const { books } = pick(found.ranked, usable, new Set([book.id]));
  for (const similar of books) saveBook(similar, false);
  return books;
}

// --- the feed ------------------------------------------------------------------------

/** How much a shelf book says about this reader's taste; 0 for one they did not like. */
function weight(book: ShelfBook): number {
  const rating = book.shelf.myRating;
  if (rating && rating <= 2) return 0;
  const byStatus = { reading: 3, read: 2, want: 2, library: 1 }[book.shelf.status];
  return byStatus + (rating && rating >= 4 ? rating - 2 : 0);
}

function because(book: ShelfBook): string {
  if (book.shelf.myRating && book.shelf.myRating >= 4) return `Because you rated ${book.title} ${book.shelf.myRating} stars`;
  const verb = { reading: "are reading", read: "finished", want: "want to read", library: "have" }[book.shelf.status];
  return `Because you ${verb} ${book.title}`;
}

function signature(shelf: ShelfBook[], rows: FeedbackRow[]): string {
  return [
    ...shelf.map((book) => `${book.id}:${book.shelf.status}:${book.shelf.myRating ?? ""}`),
    ...rows.map((row) => `${row.kind}:${row.book_id}`),
  ]
    .sort()
    .join("|");
}

async function build(shelf: ShelfBook[], rows: FeedbackRow[]): Promise<Suggestions> {
  const usable = filterFor(shelf, rows);
  const shelfSeeds = shelf
    .map((book) => ({ book: book as Book, weight: weight(book), title: because(book) }))
    .filter((seed) => seed.weight > 0)
    .sort((a, b) => b.weight - a.weight)
    .slice(0, SEEDS);
  // "More like this" makes a book a seed, as strong as one rated four stars.
  const moreSeeds = (
    await Promise.all(
      rows
        .filter((row) => row.kind === "more")
        .slice(0, MORE_SEEDS)
        .map(async (row) => {
          const book = await loadBook(row.book_id).catch(() => undefined);
          return book ? { book, weight: 4, title: `More like ${book.title}, as you asked` } : undefined;
        }),
    )
  ).filter((seed) => seed !== undefined);
  const seeds = [...moreSeeds, ...shelfSeeds];

  const [found, next] = await Promise.all([
    Promise.all(seeds.map((seed) => likeness(seed.book).catch(() => undefined))),
    nextInSeries({ lookUp: 3, timeoutMs: 12_000 }).catch(() => []),
  ]);
  const taken = new Set<string>();
  const groups: SuggestionGroup[] = [];

  // First: the next book in each series being read or finished. It may already be on Want to read;
  // it still belongs here, as the reminder that it is next.
  const hidden = new Set(rows.filter((row) => row.kind === "hide").map((row) => row.book_id));
  const nextBooks = next.filter((entry) => entry.status !== "read" && entry.status !== "reading" && !hidden.has(entry.book.id));
  if (nextBooks.length) {
    for (const entry of nextBooks) taken.add(entry.book.id);
    groups.push({
      kind: "series",
      title: "Next in your series",
      reason: nextBooks.length === 1 ? nextBooks[0].reason : nextBooks.slice(0, 2).map((entry) => entry.reason).join(" "),
      books: nextBooks.map((entry) => entry.book),
    });
  }
  seeds.forEach((seed, i) => {
    const like = found[i];
    if (!like) return;
    const { books, fromAuthor } = pick(like.ranked, usable, taken);
    if (books.length < 3) return;
    groups.push({ title: seed.title, reason: reasonLine(like, fromAuthor), becauseOf: seed.book.id, books });
  });

  const popular = (await getTrending(40).catch(() => [])).filter((book) => usable(book) && !taken.has(book.id)).slice(0, PER_GROUP);
  if (popular.length >= 3) groups.push({ title: "Popular with readers this week", reason: "What Open Library's readers picked up most in the last seven days", books: popular });

  // Kept in the catalogue, so opening one from the feed does not have to look it up again.
  for (const group of groups) for (const book of group.books) saveBook(book, false);
  return { groups, builtAt: new Date().toISOString() };
}

let building: Promise<Suggestions> | undefined;

function rebuild(shelf: ShelfBook[], rows: FeedbackRow[], kept: Suggestions | undefined): Promise<Suggestions> {
  building ??= build(shelf, rows)
    .then((fresh) => {
      // Nothing came back (no connection): keep showing what there was.
      if (fresh.groups.length === 0 && kept) return kept;
      db()
        .prepare(
          `INSERT INTO suggestions (id, body, signature, built_at) VALUES (1, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET body = excluded.body, signature = excluded.signature, built_at = excluded.built_at`,
        )
        .run(JSON.stringify(fresh), signature(shelf, rows), fresh.builtAt);
      return fresh;
    })
    .finally(() => {
      building = undefined;
    });
  return building;
}

/** Hidden books leave at once, without waiting for the feed to be worked out again. */
function withoutHidden(suggestions: Suggestions, shelf: ShelfBook[], rows: FeedbackRow[]): Suggestions {
  const usable = filterFor(shelf, rows);
  const hidden = new Set(rows.filter((row) => row.kind === "hide").map((row) => row.book_id));
  const started = new Set(shelf.filter((book) => book.shelf.status === "read" || book.shelf.status === "reading").map((book) => book.id));
  // The series row keeps books on Want to read; it only loses hidden ones and ones since started.
  const keep = (group: SuggestionGroup) => (book: Book) => (group.kind === "series" ? !hidden.has(book.id) && !started.has(book.id) : usable(book));
  return {
    ...suggestions,
    groups: suggestions.groups.map((group) => ({ ...group, books: group.books.filter(keep(group)) })).filter((group) => group.books.length > 0),
  };
}

/**
 * The feed. A copy is kept for a day, or until the shelves or the reader's feedback change. When
 * the copy is out of date it is still returned at once and a new one is worked out behind it, so
 * the home page never waits; only the very first visit does.
 */
export async function getSuggestions(): Promise<Suggestions> {
  const shelf = listShelf();
  const rows = feedbackRows();
  const row = db().prepare("SELECT body, signature, built_at AS builtAt FROM suggestions WHERE id = 1").get() as
    | { body: string; signature: string; builtAt: string }
    | undefined;
  const kept = row ? (JSON.parse(row.body) as Suggestions) : undefined;
  const current = row && row.signature === signature(shelf, rows) && Date.now() - Date.parse(row.builtAt) < KEEP_MS;
  if (kept && current) return withoutHidden(kept, shelf, rows);
  if (kept) {
    void rebuild(shelf, rows, kept).catch(() => undefined);
    return withoutHidden(kept, shelf, rows);
  }
  return rebuild(shelf, rows, undefined).catch(() => ({ groups: [], builtAt: new Date().toISOString() }));
}

/**
 * One genre, nearest this reader's taste first: the genre's most-read books, each moved up for
 * every subject or author it shares with the books that make up the feed. Kept for a day.
 */
export async function genreSuggestions(genre: GenreId): Promise<Suggestions> {
  const spec = GENRES.find((g) => g.id === genre)!;
  const shelf = listShelf();
  const rows = feedbackRows();
  const key = `genre:${genre}`;
  const sig = signature(shelf, rows);
  const kept = db().prepare("SELECT body, signature, built_at AS builtAt FROM feed_cache WHERE key = ?").get(key) as
    | { body: string; signature: string; builtAt: string }
    | undefined;
  if (kept && kept.signature === sig && Date.now() - Date.parse(kept.builtAt) < KEEP_MS) {
    return withoutHidden(JSON.parse(kept.body) as Suggestions, shelf, rows);
  }

  const usable = filterFor(shelf, rows);
  const [{ books: found }, tastes] = await Promise.all([
    mostRead(spec.query, 60).catch(() => ({ books: [] as Book[], found: 0 })),
    Promise.all(
      shelf
        .filter((book) => weight(book) > 0)
        .slice(0, SEEDS)
        .map((book) => likeness(book).catch(() => undefined)),
    ),
  ]);
  const likedSubjects = new Set(tastes.flatMap((t) => t?.subjects ?? []).map((s) => s.toLowerCase()));
  const likedAuthors = new Set(shelf.filter((book) => weight(book) > 0).flatMap((book) => book.authors.map(plain)));
  const scored = found
    .filter(usable)
    .map((book, rank) => {
      const shared = book.categories.filter((c) => likedSubjects.has(c.toLowerCase())).length;
      const byLiked = book.authors.some((a) => likedAuthors.has(plain(a))) ? 1 : 0;
      return { book, score: 1 - rank / found.length + shared * 0.35 + byLiked * 0.5 };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 24)
    .map((entry) => entry.book);
  const fresh: Suggestions = {
    groups: scored.length
      ? [{ title: `${spec.label} for you`, reason: `The most-read ${spec.label.toLowerCase()}, the ones nearest your taste first`, books: scored }]
      : [],
    builtAt: new Date().toISOString(),
  };
  for (const book of scored) saveBook(book, false);
  if (scored.length) {
    db()
      .prepare(
        `INSERT INTO feed_cache (key, body, signature, built_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET body = excluded.body, signature = excluded.signature, built_at = excluded.built_at`,
      )
      .run(key, JSON.stringify(fresh), sig, fresh.builtAt);
  } else if (kept) {
    return withoutHidden(JSON.parse(kept.body) as Suggestions, shelf, rows);
  }
  return fresh;
}
