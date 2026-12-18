import { db } from "./db";
import { findBookItem, gutenbergByOpenLibrary, gutenbergIds } from "./sources/wikidata";
import type { Book } from "./types";

/**
 * Free, legal EPUBs of public-domain books, linked to the book automatically.
 *
 * Open Library's search already says whether Internet Archive offers a book freely ("public") or
 * only lends it ("borrowable", "printdisabled": copy-protected, never downloaded here). For a
 * public one the cleanest text wins: Project Gutenberg (found through Wikidata, which records each
 * book's Gutenberg number), else Internet Archive's own EPUB, which is made from page scans by
 * text recognition and reads less smoothly. Found once and kept; narrating it is the reader's choice.
 */
export type FreeEdition = {
  source: "gutenberg" | "archive";
  /** "Project Gutenberg", "Internet Archive (from scans)". */
  label: string;
  epubUrl: string;
  pageUrl: string;
  /** False for text read from page scans. */
  clean: boolean;
};

const HEADERS = { "User-Agent": "Bookly/0.1 (personal book app)" };
const RECHECK_MS = 30 * 86_400_000;
const MAX_BYTES = 100 * 1024 * 1024;
const TABLE = `
CREATE TABLE IF NOT EXISTS free_editions (
  book_id    TEXT PRIMARY KEY,
  access     TEXT,
  ia         TEXT,
  edition    TEXT,
  checked_at TEXT
);`;

const holder = globalThis as unknown as { booklyFreeTable?: boolean };
function table() {
  if (!holder.booklyFreeTable) {
    db().exec(TABLE);
    holder.booklyFreeTable = true;
  }
  return db();
}

type Row = { book_id: string; access: string | null; ia: string | null; edition: string | null; checked_at: string | null };

function row(bookId: string): Row | undefined {
  return table().prepare("SELECT * FROM free_editions WHERE book_id = ?").get(bookId) as Row | undefined;
}

/** Remember what a search said about each book's free availability (no extra requests). */
export function noteAccess(books: Book[]): void {
  const upsert = table().prepare(
    `INSERT INTO free_editions (book_id, access, ia) VALUES (?, ?, ?)
     ON CONFLICT(book_id) DO UPDATE SET access = excluded.access, ia = excluded.ia`,
  );
  for (const book of books) if (book.ebookAccess) upsert.run(book.id, book.ebookAccess, JSON.stringify(book.iaIds ?? []));
}

/** "public", "borrowable", "printdisabled", "no_ebook", or undefined when not known yet. */
export function knownAccess(bookId: string): string | undefined {
  return row(bookId)?.access ?? undefined;
}

/** The free edition already found for a book, without looking anything up. */
export function linkedEdition(bookId: string): FreeEdition | undefined {
  const edition = row(bookId)?.edition;
  return edition ? (JSON.parse(edition) as FreeEdition) : undefined;
}

async function getJson<T>(url: string, timeout = 10_000): Promise<T | undefined> {
  const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(timeout) });
  return res.ok ? ((await res.json()) as T) : undefined;
}

/** For a book never seen in a search: ask Open Library once. */
async function accessFromOpenLibrary(book: Book): Promise<{ access?: string; ia: string[] }> {
  if (!book.openLibraryKey) return { ia: [] };
  const data = await getJson<{ docs?: { ebook_access?: string; ia?: string[] }[] }>(
    `https://openlibrary.org/search.json?q=key:/works/${book.openLibraryKey}&fields=ebook_access,ia&limit=1`,
  );
  const doc = data?.docs?.[0];
  return { access: doc?.ebook_access, ia: doc?.ia?.slice(0, 12) ?? [] };
}

/** "frankenstein" and "frankenstein or the modern prometheus" are the same book: one title starts the other. */
function titlesAgree(a: string, b: string): boolean {
  const norm = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/^(the|a|an) /, "").trim();
  const [x, y] = [norm(a), norm(b)];
  return Boolean(x && y) && (x === y || x.startsWith(`${y} `) || y.startsWith(`${x} `));
}

async function gutenbergId(book: Book): Promise<number | undefined> {
  // By the Open Library id Wikidata records, checking the title agrees.
  if (book.openLibraryKey) {
    const found = (await gutenbergByOpenLibrary(book.openLibraryKey).catch(() => [])).find((item) => titlesAgree(item.title, book.title));
    if (found?.ids[0]) return found.ids[0];
  }
  // Otherwise by title and author.
  const item = await findBookItem(book);
  return item ? (await gutenbergIds(item))[0] : undefined;
}

async function fromGutenberg(book: Book): Promise<FreeEdition | undefined> {
  const id = await gutenbergId(book);
  if (!id) return undefined;
  return {
    source: "gutenberg",
    label: "Project Gutenberg",
    // The text-only EPUB: the same words, a fraction of the size of the illustrated one.
    epubUrl: `https://www.gutenberg.org/ebooks/${id}.epub.noimages`,
    pageUrl: `https://www.gutenberg.org/ebooks/${id}`,
    clean: true,
  };
}

type ArchiveMetadata = { metadata?: { collection?: string | string[]; "access-restricted-item"?: string }; files?: { name: string; format?: string }[] };

async function fromArchive(ids: string[]): Promise<FreeEdition | undefined> {
  let scanned: FreeEdition | undefined;
  for (const id of ids.slice(0, 8)) {
    const meta = await getJson<ArchiveMetadata>(`https://archive.org/metadata/${encodeURIComponent(id)}`, 8_000).catch(() => undefined);
    if (!meta?.files || meta.metadata?.["access-restricted-item"] === "true") continue;
    const collections = [meta.metadata?.collection ?? []].flat();
    if (collections.some((c) => /inlibrary|printdisabled|lendinglibrary/i.test(c))) continue; // lend-only copies
    const epub = meta.files.find((f) => /\.epub$/i.test(f.name) && !/_encrypted|lcp/i.test(f.name));
    if (!epub) continue;
    const edition: FreeEdition = {
      source: "archive",
      label: "Internet Archive",
      epubUrl: `https://archive.org/download/${encodeURIComponent(id)}/${encodeURIComponent(epub.name)}`,
      pageUrl: `https://archive.org/details/${encodeURIComponent(id)}`,
      clean: false,
    };
    // Internet Archive keeps copies of Project Gutenberg texts too: those are clean, so take one at once.
    if (collections.some((c) => /gutenberg/i.test(c))) return { ...edition, label: "Internet Archive (Project Gutenberg text)", clean: true };
    scanned ??= { ...edition, label: "Internet Archive (from scans)" };
  }
  return scanned;
}

/**
 * The free edition of a public-domain book: looked up once (Gutenberg, then Internet Archive) and
 * linked to the book; checked again after a month. Undefined for books that are not public domain.
 */
export async function findFreeEdition(book: Book): Promise<FreeEdition | undefined> {
  const kept = row(book.id);
  if (kept?.checked_at && Date.now() - Date.parse(kept.checked_at) < RECHECK_MS) return linkedEdition(book.id);

  let access = kept?.access ?? book.ebookAccess ?? undefined;
  let ia: string[] = kept?.ia ? (JSON.parse(kept.ia) as string[]) : (book.iaIds ?? []);
  if (!access) ({ access, ia } = await accessFromOpenLibrary(book).catch(() => ({ access: undefined, ia: [] as string[] })));

  let edition: FreeEdition | undefined;
  if (access === "public") {
    edition = (await fromGutenberg(book).catch(() => undefined)) ?? (await fromArchive(ia).catch(() => undefined));
  }
  table()
    .prepare(
      `INSERT INTO free_editions (book_id, access, ia, edition, checked_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(book_id) DO UPDATE SET access = excluded.access, ia = excluded.ia, edition = excluded.edition, checked_at = excluded.checked_at`,
    )
    .run(book.id, access ?? null, JSON.stringify(ia), edition ? JSON.stringify(edition) : null, new Date().toISOString());
  return edition;
}

const ALLOWED_HOSTS = /^(www\.)?gutenberg\.org$|^([a-z0-9-]+\.)*archive\.org$/i;

/**
 * Download the book's linked free edition. Only the URL found by the lookup above is fetched,
 * only from Gutenberg or Internet Archive (also after redirects), at most 100 MB, and only if it
 * is a zip (every EPUB is).
 */
export async function downloadFreeEdition(book: Book): Promise<Buffer> {
  const edition = linkedEdition(book.id) ?? (await findFreeEdition(book));
  if (!edition) throw new Error("This book has no free edition.");
  if (!ALLOWED_HOSTS.test(new URL(edition.epubUrl).hostname)) throw new Error("Unexpected download address.");
  const res = await fetch(edition.epubUrl, { headers: HEADERS, signal: AbortSignal.timeout(5 * 60_000) });
  if (!res.ok || !res.body) throw new Error(`The download failed (${res.status}).`);
  if (!ALLOWED_HOSTS.test(new URL(res.url).hostname)) throw new Error("The download was sent somewhere unexpected.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.length;
    if (size > MAX_BYTES) throw new Error("The free edition is larger than 100 MB.");
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks);
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new Error("The free edition is not an EPUB.");
  return bytes;
}
