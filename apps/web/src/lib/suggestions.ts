import { listShelf, saveBook } from "./books";
import { db } from "./db";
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
 */
export type SuggestionGroup = {
  title: string;
  /** One line on why these are here: "Also about self-realization and fables, or by Paulo Coelho". */
  reason?: string;
  /** The shelf book these follow from; absent for the popular list. */
  becauseOf?: string;
  books: Book[];
};

export type Suggestions = { groups: SuggestionGroup[]; builtAt: string };

const KEEP_MS = 24 * 3_600_000;
const SEEDS = 4;
const PER_GROUP = 12;
// Open Library subjects are a mix of real topics and catalogue noise.
const NOISE = /translation|language|edition|bestseller|large type|reading material|accessible book|protected daisy|in library|comic|graphic novel|general|literary|^fiction|fiction$|literature|juvenile|award|open library|staff pick|long now|novela|reading level|\d/i;
const NOT_A_BOOK = /\b(summary|study guide|workbook|analysis|sparknotes|cliffsnotes|teacher'?s guide|colou?ring book|journal|box(ed)? set|collection|companion|notebook)\b/i;

function signature(shelf: ShelfBook[]): string {
  return shelf.map((book) => `${book.id}:${book.shelf.status}:${book.shelf.myRating ?? ""}`).sort().join("|");
}

/** How much a shelf book says about this reader's taste; 0 for one they did not like. */
function weight(book: ShelfBook): number {
  const rating = book.shelf.myRating;
  if (rating && rating <= 2) return 0;
  const byStatus = { reading: 3, read: 2, want: 2, library: 1 }[book.shelf.status];
  return byStatus + (rating && rating >= 4 ? rating - 2 : 0);
}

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

function because(book: ShelfBook): string {
  if (book.shelf.myRating && book.shelf.myRating >= 4) return `Because you rated ${book.title} ${book.shelf.myRating} stars`;
  const verb = { reading: "are reading", read: "finished", want: "want to read", library: "have" }[book.shelf.status];
  return `Because you ${verb} ${book.title}`;
}

function list(words: string[]): string {
  return words.length < 2 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

async function build(shelf: ShelfBook[]): Promise<Suggestions> {
  const shelved = new Set(shelf.map((book) => book.id));
  const shelfTitles = new Set(shelf.map((book) => plain(book.title)));
  const seeds = shelf
    .map((book) => ({ book, weight: weight(book) }))
    .filter((seed) => seed.weight > 0)
    .sort((a, b) => b.weight - a.weight || Date.parse(b.book.shelf.addedAt) - Date.parse(a.book.shelf.addedAt))
    .slice(0, SEEDS);

  const taken = new Set<string>();
  const usable = (book: Book) =>
    !shelved.has(book.id) && !taken.has(book.id) && !shelfTitles.has(plain(book.title)) && !NOT_A_BOOK.test(book.title) && Boolean(book.coverUrl);

  const perSeed = await Promise.all(
    seeds.map(async ({ book, weight: seedWeight }) => {
      const workId = book.openLibraryKey ?? (await findOnOpenLibrary(book).catch(() => undefined))?.openLibraryKey;
      const taste = workId ? await getWorkTaste(workId).catch(() => undefined) : undefined;
      if (!taste) return undefined;
      const subjects = tellingSubjects(taste.subjects);
      const none = { books: [] as Book[], found: 0 };
      const [byAuthor, ...bySubject] = await Promise.all([
        taste.authorKeys[0] ? mostRead(`author_key:${taste.authorKeys[0]}`, 10).catch(() => none) : Promise.resolve(none),
        ...subjects.map((subject) => mostRead(`subject:"${subject}"`, 14).catch(() => none)),
      ]);
      // A book scores for every list it is on, more the nearer the top. A subject shared by few
      // works ("alchemists") says more than a broad one ("voyages and travels"), and the
      // author's own books count a little extra.
      const scores = new Map<string, { book: Book; score: number; author: boolean }>();
      const add = (books: Book[], factor: number, author: boolean) =>
        books.forEach((found, rank) => {
          const entry = scores.get(found.id) ?? { book: found, score: 0, author };
          entry.score += seedWeight * factor * (1 - (rank / books.length) * 0.6);
          scores.set(found.id, entry);
        });
      add(byAuthor.books, 1.3, true);
      const told = subjects.map((subject, i) => ({ subject, ...bySubject[i] })).filter((entry) => entry.books.length > 0);
      told.forEach((entry) => add(entry.books, 2 / Math.log10(entry.found + 10), false));
      // Name the narrowest subjects in the "why" line.
      const named = told.sort((a, b) => a.found - b.found).map((entry) => entry.subject);
      return { seed: book, subjects: named, author: taste.authorNames[0], ranked: [...scores.values()].sort((a, b) => b.score - a.score) };
    }),
  );

  const groups: SuggestionGroup[] = [];
  for (const found of perSeed) {
    if (!found) continue;
    const books: Book[] = [];
    let fromAuthor = 0;
    for (const candidate of found.ranked) {
      if (!usable(candidate.book) || (candidate.author && fromAuthor >= 4)) continue;
      if (candidate.author) fromAuthor += 1;
      books.push(candidate.book);
      taken.add(candidate.book.id);
      if (books.length === PER_GROUP) break;
    }
    if (books.length < 3) continue;
    const about = found.subjects.length ? `Also about ${list(found.subjects.slice(0, 3).map((s) => s.toLowerCase()))}` : "";
    const by = found.author && fromAuthor ? `by ${found.author}` : "";
    groups.push({ title: because(found.seed), reason: [about, by].filter(Boolean).join(", or "), becauseOf: found.seed.id, books });
  }

  const popular = (await getTrending(40).catch(() => [])).filter(usable).slice(0, PER_GROUP);
  if (popular.length >= 3) groups.push({ title: "Popular with readers this week", reason: "What Open Library's readers picked up most in the last seven days", books: popular });

  // Kept in the catalogue, so opening one from the feed does not have to look it up again.
  for (const group of groups) for (const book of group.books) saveBook(book, false);
  return { groups, builtAt: new Date().toISOString() };
}

let building: Promise<Suggestions> | undefined;

function rebuild(shelf: ShelfBook[], kept: Suggestions | undefined): Promise<Suggestions> {
  building ??= build(shelf)
    .then((fresh) => {
      // Nothing came back (no connection): keep showing what there was.
      if (fresh.groups.length === 0 && kept) return kept;
      db()
        .prepare(
          `INSERT INTO suggestions (id, body, signature, built_at) VALUES (1, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET body = excluded.body, signature = excluded.signature, built_at = excluded.built_at`,
        )
        .run(JSON.stringify(fresh), signature(shelf), fresh.builtAt);
      return fresh;
    })
    .finally(() => {
      building = undefined;
    });
  return building;
}

/**
 * The feed. A copy is kept for a day, or until the shelves change. When the
 * copy is out of date it is still returned at once and a new one is worked
 * out behind it, so the home page never waits; only the very first visit does.
 */
export async function getSuggestions(): Promise<Suggestions> {
  const shelf = listShelf();
  const row = db().prepare("SELECT body, signature, built_at AS builtAt FROM suggestions WHERE id = 1").get() as
    | { body: string; signature: string; builtAt: string }
    | undefined;
  const kept = row ? (JSON.parse(row.body) as Suggestions) : undefined;
  const current = row && row.signature === signature(shelf) && Date.now() - Date.parse(row.builtAt) < KEEP_MS;
  if (kept && current) return kept;
  if (kept) {
    void rebuild(shelf, kept).catch(() => undefined);
    return kept;
  }
  return rebuild(shelf, undefined).catch(() => ({ groups: [], builtAt: new Date().toISOString() }));
}
