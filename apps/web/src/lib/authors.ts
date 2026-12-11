import { listShelf } from "./books";
import { db } from "./db";
import { shelfFinder } from "./series";
import { plain } from "./sources/apple-books";
import { getAuthor, getAuthorWorks, getWorkTaste, searchAuthors, type AuthorWork } from "./sources/open-library";
import type { ShelfStatus } from "./types";

/**
 * An author's page: name, photo and a short biography (Open Library's author record, with the
 * opening of their Wikipedia article when Wikidata links one), and their books with English
 * editions, from Open Library. Kept for a week.
 */
export type AuthorPage = {
  /** Open Library author key, OL79034A */
  key: string;
  name: string;
  /** "1920–1986" */
  years?: string;
  photoUrl?: string;
  bio?: string;
  bioSource?: { name: string; url: string };
  openLibraryUrl: string;
  wikipediaUrl?: string;
  /** The most read first. */
  works: AuthorWork[];
  fetchedAt: string;
};

export type AuthorSort = "readers" | "rating";

export type AuthorView = Omit<AuthorPage, "works"> & {
  sort: AuthorSort;
  works: (AuthorWork & { status?: ShelfStatus })[];
  /** How many of the works are on the owner's shelves. */
  onShelves: number;
};

const KEEP_MS = 7 * 86_400_000;
const HEADERS = { "User-Agent": "Bookly/0.1 (personal book app)" };
const pending = new Map<string, Promise<AuthorPage | undefined>>();
const AUTHOR_KEY = /^OL\d+A$/;

const holder = globalThis as unknown as { booklyAuthorTables?: boolean };
function tables() {
  const conn = db();
  if (!holder.booklyAuthorTables) {
    conn.exec(`
      CREATE TABLE IF NOT EXISTS author_pages (
        author_key TEXT PRIMARY KEY,
        body       TEXT NOT NULL,
        fetched_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS author_names (
        name       TEXT PRIMARY KEY,
        author_key TEXT NOT NULL
      );`);
    holder.booklyAuthorTables = true;
  }
  return conn;
}

export const isAuthorKey = (text: string) => AUTHOR_KEY.test(text);

const lastName = (name: string) => plain(name).split(" ").pop() ?? "";

/**
 * The Open Library key of an author named on a book. With the book, its own record says which
 * author is meant; otherwise the author of that name with the most works.
 */
export async function resolveAuthorKey(nameOrKey: string, bookId?: string): Promise<string | undefined> {
  if (isAuthorKey(nameOrKey)) return nameOrKey;
  const name = nameOrKey.trim();
  if (!name) return undefined;
  const conn = tables();
  const remembered = conn.prepare("SELECT author_key FROM author_names WHERE name = ?").get(plain(name)) as { author_key: string } | undefined;
  if (remembered) return remembered.author_key;

  let key: string | undefined;
  const work = bookId ? (db().prepare("SELECT openlibrary_key FROM books WHERE id = ?").get(bookId) as { openlibrary_key: string | null } | undefined) : undefined;
  if (work?.openlibrary_key) {
    const taste = await getWorkTaste(work.openlibrary_key).catch(() => undefined);
    if (taste) {
      const i = taste.authorNames.findIndex((n) => plain(n) === plain(name));
      const j = i >= 0 ? i : taste.authorNames.findIndex((n) => lastName(n) === lastName(name));
      key = j >= 0 ? taste.authorKeys[j] : undefined;
    }
  }
  if (!key) {
    const found = await searchAuthors(name).catch(() => []);
    const exact = found.filter((a) => plain(a.name) === plain(name) || a.alternateNames.some((n) => plain(n) === plain(name)));
    key = (exact[0] ?? found.find((a) => lastName(a.name) === lastName(name)))?.key;
  }
  if (key) conn.prepare("INSERT INTO author_names (name, author_key) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET author_key = excluded.author_key").run(plain(name), key);
  return key;
}

/** The year in "8 October 1920", "December 16, 1775" or "c. 1564". */
const year = (date?: string) => date?.match(/\b\d{3,4}\b(?!.*\b\d{3,4}\b)/)?.[0];

/** Open Library biographies are markdown with footnote links; keep the words. */
function tidyBio(text: string): string {
  return text
    .replace(/\r/g, "")
    .replace(/^\s*\[\d+\]:.*$/gm, "")
    .replace(/\(\[[^\]]*\]\[\d+\]\)/g, "")
    .replace(/\[([^\]]+)\]\((?:[^()]|\([^)]*\))*\)/g, "$1")
    .replace(/\[([^\]]+)\]\[\d+\]/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

type WikipediaSummary = { title: string; extract?: string; thumbnail?: { source?: string }; content_urls?: { desktop?: { page?: string } }; type?: string };

/** The opening of the author's English Wikipedia article, found through their Wikidata item. */
async function wikipediaSummary(wikidata: string | undefined, wikipediaUrl: string | undefined): Promise<WikipediaSummary | undefined> {
  let title = wikipediaUrl?.match(/en\.wikipedia\.org\/wiki\/([^?#]+)/)?.[1];
  if (!title && wikidata) {
    const qs = new URLSearchParams({ action: "wbgetentities", ids: wikidata, props: "sitelinks", sitefilter: "enwiki", format: "json" });
    const response = await fetch(`https://www.wikidata.org/w/api.php?${qs}`, { headers: HEADERS, cache: "no-store", signal: AbortSignal.timeout(8000) });
    if (response.ok) {
      const data = (await response.json()) as { entities?: Record<string, { sitelinks?: { enwiki?: { title?: string } } }> };
      const found = data.entities?.[wikidata]?.sitelinks?.enwiki?.title;
      if (found) title = encodeURIComponent(found.replace(/ /g, "_"));
    }
  }
  if (!title) return undefined;
  const response = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${title}`, { headers: HEADERS, cache: "no-store", signal: AbortSignal.timeout(8000) });
  if (!response.ok) return undefined;
  const summary = (await response.json()) as WikipediaSummary;
  return summary.type === "disambiguation" ? undefined : summary;
}

/** Study guides, summaries, boxed sets and omnibus editions are not the author's books. */
const NOT_A_BOOK =
  /\b(summary|summaries|study guide|sparknotes|cliffs? ?notes|york notes|analysis|workbook|notes on|companion to|quiz|trivia|unofficial|box(ed)? ?set|\d+ books? collection|collection set|coloring book|calendar|reader's guide|teacher's guide|literature guide|trilogy|omnibus|complete (novels|works)|works of|collection|bundle|assortment|2-for-1|large print|\bLP|intl|carton of)\b/i;

/** For comparing titles: "Love & Freindship" is "Love and Freindship", "Memorys Legion" is "Memory's Legion". */
const titleKey = (title: string) => plain(title.replace(/['’‘`]/g, "").replace(/&/g, " and "));

async function gather(key: string): Promise<AuthorPage | undefined> {
  const [author, works] = await Promise.all([getAuthor(key), getAuthorWorks(key, 100).catch(() => [] as AuthorWork[])]);
  if (!author) return undefined;
  const wiki = await wikipediaSummary(author.wikidata, author.wikipedia).catch(() => undefined);

  // A work Bookly already has keeps the title it has here: Open Library sometimes picks a
  // two-language edition's title ("Alchemik" for The Alchemist).
  const known = new Map<string, string>();
  if (works.length) {
    const rows = db()
      .prepare(`SELECT id, title FROM books WHERE id IN (${works.map(() => "?").join(",")})`)
      .all(...works.map((work) => work.id)) as { id: string; title: string }[];
    for (const row of rows) known.set(row.id, row.title);
  }
  const titled = works.map((work) => ({ ...work, title: known.get(work.id) ?? work.title }));

  const seen = new Set<string>();
  const firstPass = titled.filter((work) => {
    if (NOT_A_BOOK.test(work.title) || NOT_A_BOOK.test(work.subtitle ?? "")) return false;
    const title = titleKey(work.title);
    if (!title || title === titleKey(author.name) || seen.has(title)) return false; // the same book filed as two works
    seen.add(title);
    return true;
  });
  // Two or more of the author's books bound together ("Emma / Persuasion", "Lady Susan, The Watsons").
  const kept = firstPass.filter((work) => {
    const parts = work.title.split(/\s*(?:\/|;|,|&|\band\b)\s*/i).map(titleKey).filter(Boolean);
    return parts.length < 2 || parts.filter((part) => part !== titleKey(work.title) && seen.has(part)).length < 2;
  });

  const born = year(author.birth);
  const died = year(author.death);
  const openLibraryUrl = `https://openlibrary.org/authors/${author.key}`;
  const wikiUrl = wiki?.content_urls?.desktop?.page;
  const bio = wiki?.extract?.trim() || (author.bio ? tidyBio(author.bio) : undefined);
  return {
    key: author.key,
    name: author.name,
    years: born && died ? `${born}–${died}` : born ? `Born ${born}` : died ? `Died ${died}` : undefined,
    photoUrl: author.photoUrl ?? wiki?.thumbnail?.source,
    bio: bio || undefined,
    bioSource: wiki?.extract ? { name: "Wikipedia", url: wikiUrl ?? `https://en.wikipedia.org/wiki/${wiki.title}` } : bio ? { name: "Open Library", url: openLibraryUrl } : undefined,
    openLibraryUrl,
    wikipediaUrl: wikiUrl,
    // The first two dozen, then only books more than a handful of readers have shelved: the long tail is mostly odd editions.
    works: kept.filter((work, i) => i < 24 || work.readers >= 5).slice(0, 60),
    fetchedAt: new Date().toISOString(),
  };
}

/** The author's page, from what is kept when it is recent enough, otherwise fetched now. */
export async function loadAuthor(key: string, options: { refresh?: boolean } = {}): Promise<AuthorPage | undefined> {
  const conn = tables();
  const row = conn.prepare("SELECT body FROM author_pages WHERE author_key = ?").get(key) as { body: string } | undefined;
  const kept = row ? (JSON.parse(row.body) as AuthorPage) : undefined;
  if (kept && !options.refresh && Date.now() - Date.parse(kept.fetchedAt) < KEEP_MS) return kept;
  let running = pending.get(key);
  if (!running) {
    running = gather(key)
      .then((fresh) => {
        if (fresh) {
          conn
            .prepare("INSERT INTO author_pages (author_key, body, fetched_at) VALUES (?, ?, ?) ON CONFLICT(author_key) DO UPDATE SET body = excluded.body, fetched_at = excluded.fetched_at")
            .run(key, JSON.stringify(fresh), fresh.fetchedAt);
        }
        return fresh;
      })
      .catch((error) => {
        if (kept) return kept; // no connection: what was there before
        throw error;
      })
      .finally(() => pending.delete(key));
    pending.set(key, running);
  }
  return running;
}

/** Fewer ratings than this and an average says little, so "Highest rated" puts the book after the rest. */
const ENOUGH_RATINGS = 5;

/** The page as the owner sees it: sorted as asked, with the shelf each book is on. */
export function viewAuthor(page: AuthorPage, sort: AuthorSort = "readers"): AuthorView {
  const find = shelfFinder(listShelf());
  const works = page.works.map((work) => ({ ...work, status: find(work)?.shelf.status }));
  if (sort === "rating") {
    const rating = (work: AuthorWork) => {
      const best = Object.values(work.ratings).sort((a, b) => b.count - a.count)[0];
      return best && best.count >= ENOUGH_RATINGS ? best.average : -1;
    };
    works.sort((a, b) => rating(b) - rating(a) || b.readers - a.readers);
  }
  return { ...page, sort, works, onShelves: works.filter((work) => work.status).length };
}
