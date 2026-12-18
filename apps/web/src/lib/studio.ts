import fs from "node:fs";
import path from "node:path";
import { findUploadCandidates, knownCandidates, downloadUpload, languageName, rankCandidates, scoreCandidate } from "./archive-uploads";
import {
  audioStatus,
  cancelJob,
  createJob,
  epubPath,
  hasEpub,
  listTracks,
  moveJob,
  narratedFromLaptop,
  pauseJob,
  pump,
  pumpProblem,
  resumeJob,
  type TtsModel,
} from "./audio";
import { loadBook, searchBooks } from "./books";
import { DATA_DIR, db, getSetting } from "./db";
import { chapterCount, readEpubText } from "./epub-text";
import { isPdf, pdfToEpub } from "./pdf-to-epub";
import { downloadFreeEdition, findFreeEdition, knownAccess, linkedEdition, type FreeEdition } from "./free-editions";
import { booksWithManga, getVolume } from "./manga";
import {
  TYPICAL_CHARS,
  voiceMinutes,
  voiceName,
  type Badge,
  type BookDetail,
  type Candidate,
  type DoneItem,
  type JobBrief,
  type JobState,
  type LibraryItem,
  type Narrator,
  type Place,
  type Rail,
  type RailItem,
  type SearchItem,
  type SourceChoice,
  type StartFacts,
  type StudioBook,
  type TextOptions,
  type TextSource,
} from "./studio-shared";
import type { Book, ShelfStatus } from "./types";

/**
 * The narration studio's data: which books can be narrated and from what, the text options for
 * one book, starting a narration in a chosen place in the queue, and the queue itself with
 * estimated start times. Everything shown in lists comes from what is already stored; lookups on
 * Project Gutenberg and Internet Archive happen only when a book is chosen.
 */

// --- books, cheaply -------------------------------------------------------------------------

const SHELF_LABELS: Record<ShelfStatus, string> = { reading: "Reading", want: "Want to read", read: "Finished", library: "Play Books" };
const SHELF_ORDER: ShelfStatus[] = ["reading", "want", "read", "library"];
// Muted cloth colours for the glow behind covers and for covers without a picture.
const COLORS = ["#2E3A59", "#5A1A22", "#7A4A22", "#5B3426", "#24485A", "#4A2F4F", "#24443A", "#18564a", "#304773", "#3e5893", "#522514", "#103036", "#8b4a35", "#6b2f3a", "#27495a", "#4a3f6b"];

export function bookColor(title: string): string {
  let hash = 0;
  for (const char of title) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return COLORS[hash % COLORS.length];
}

type Row = { id: string; title: string; subtitle: string | null; authors: string; cover_url: string | null; published: string | null; status: ShelfStatus | null };

function toStudio(row: Pick<Row, "id" | "title" | "authors" | "cover_url" | "published"> & { status?: ShelfStatus | null }): StudioBook {
  const authors = (typeof row.authors === "string" ? JSON.parse(row.authors) : row.authors) as string[];
  return {
    id: row.id,
    title: row.title,
    author: authors.join(", ") || "Unknown author",
    year: row.published?.slice(0, 4) || undefined,
    coverUrl: row.cover_url ?? undefined,
    color: bookColor(row.title),
    shelf: row.status ? SHELF_LABELS[row.status] : undefined,
  };
}

export function studioBook(book: Book, status?: ShelfStatus | null): StudioBook {
  return toStudio({ id: book.id, title: book.title, authors: JSON.stringify(book.authors), cover_url: book.coverUrl ?? null, published: book.published ?? null, status: status ?? shelfStatus(book.id) });
}

function shelfStatus(bookId: string): ShelfStatus | null {
  const row = db().prepare("SELECT status FROM shelf WHERE book_id = ?").get(bookId) as { status: ShelfStatus } | undefined;
  return row?.status ?? null;
}

/** Stored books by id, with their shelf, without any lookups. */
function storedBooks(ids: string[]): Map<string, Row> {
  const out = new Map<string, Row>();
  const unique = [...new Set(ids)];
  for (let i = 0; i < unique.length; i += 400) {
    const chunk = unique.slice(i, i + 400);
    const rows = db()
      .prepare(
        `SELECT books.id, books.title, books.subtitle, books.authors, books.cover_url, books.published, shelf.status
         FROM books LEFT JOIN shelf ON shelf.book_id = books.id WHERE books.id IN (${chunk.map(() => "?").join(",")})`,
      )
      .all(...chunk) as Row[];
    for (const row of rows) out.set(row.id, row);
  }
  return out;
}

function asBook(row: Row): Book {
  return { id: row.id, title: row.title, subtitle: row.subtitle ?? undefined, authors: JSON.parse(row.authors) as string[], categories: [], ratings: {} };
}

// --- where each book's text came from ---------------------------------------------------------

const TEXTS = `
CREATE TABLE IF NOT EXISTS studio_texts (
  book_id TEXT PRIMARY KEY,
  body    TEXT NOT NULL,
  set_at  TEXT NOT NULL
);`;
const holder = globalThis as unknown as { booklyStudioTables?: boolean };
function conn() {
  if (!holder.booklyStudioTables) {
    db().exec(TEXTS);
    holder.booklyStudioTables = true;
  }
  return db();
}

export function textSource(bookId: string): TextSource | undefined {
  const row = conn().prepare("SELECT body FROM studio_texts WHERE book_id = ?").get(bookId) as { body: string } | undefined;
  return row ? (JSON.parse(row.body) as TextSource) : undefined;
}

function saveSource(bookId: string, source: TextSource): void {
  const at = new Date().toISOString();
  conn()
    .prepare("INSERT INTO studio_texts (book_id, body, set_at) VALUES (?, ?, ?) ON CONFLICT(book_id) DO UPDATE SET body = excluded.body, set_at = excluded.set_at")
    .run(bookId, JSON.stringify({ ...source, setAt: at }), at);
}

function epubIds(): Set<string> {
  const dir = path.join(DATA_DIR, "epubs");
  return new Set(fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(".epub")).map((f) => f.slice(0, -5)) : []);
}

function freeLabel(edition: FreeEdition): { label: string; short: string } {
  const gutenberg = edition.pageUrl.match(/gutenberg\.org\/ebooks\/(\d+)/)?.[1];
  if (gutenberg) return { label: `Project Gutenberg #${gutenberg}`, short: `Project Gutenberg #${gutenberg}` };
  return { label: edition.label, short: edition.clean ? "a free edition" : "a free edition (from scans)" };
}

// --- jobs --------------------------------------------------------------------------------------

type JobRow = { book_id: string; model: TtsModel; state: Exclude<JobState, "none">; error: string | null; manifest: string | null; created_at: string; updated_at: string };
type ManifestTrack = { title: string; chars: number; done_chars: number; status: string };

function jobRows(): JobRow[] {
  return db().prepare("SELECT * FROM audio_jobs ORDER BY created_at").all() as JobRow[];
}

function jobRow(bookId: string): JobRow | undefined {
  return db().prepare("SELECT * FROM audio_jobs WHERE book_id = ?").get(bookId) as JobRow | undefined;
}

function waitingOrder(): string[] {
  return (db().prepare("SELECT book_id FROM audio_jobs WHERE state IN ('queued', 'paused') ORDER BY created_at").all() as { book_id: string }[]).map((r) => r.book_id);
}

export function jobBrief(bookId: string): JobBrief {
  const job = jobRow(bookId);
  if (!job) return { state: listTracks(bookId).length ? "done" : "none", percent: listTracks(bookId).length ? 100 : 0 };
  const status = audioStatus(bookId);
  const at = waitingOrder().indexOf(bookId);
  return { state: job.state, voice: job.model, position: at >= 0 ? at + 1 : undefined, percent: status.percent, error: job.error ?? undefined };
}

/**
 * Put a waiting job first in line (after the one narrating) or last. The queue is in order of
 * created_at, so this sets that time just before the first or after the last.
 */
export function placeJob(bookId: string, place: Place): void {
  const others = (
    db().prepare("SELECT created_at FROM audio_jobs WHERE state IN ('queued', 'paused') AND book_id != ? ORDER BY created_at").all(bookId) as { created_at: string }[]
  ).map((r) => Date.parse(r.created_at));
  const now = Date.now();
  const at = !others.length ? now : place === "next" ? Math.min(now, others[0] - 1000) : Math.max(now, others[others.length - 1] + 1000);
  db().prepare("UPDATE audio_jobs SET created_at = ? WHERE book_id = ?").run(new Date(at).toISOString(), bookId);
}

/** What a removal from the queue changed, so it can be undone. */
export type Removed = { state: string; createdAt: string };

export type QueueOp = "pause" | "resume" | "up" | "down" | "remove" | "restore" | "dismiss" | "undismiss" | "retry";

export async function queueOp(bookId: string, op: QueueOp, undo?: Removed): Promise<Removed | undefined> {
  const job = jobRow(bookId);
  if (!job) return undefined;
  if (op === "pause") await pauseJob(bookId);
  else if (op === "resume" || op === "retry") resumeJob(bookId);
  else if (op === "up") moveJob(bookId, -1);
  else if (op === "down") moveJob(bookId, 1);
  else if (op === "remove") {
    const before = { state: job.state, createdAt: job.created_at };
    await cancelJob(bookId);
    return before;
  } else if (op === "restore" && undo && job.state === "cancelled") {
    // A job that was narrating comes back as queued: it carries on from its chapters already done.
    const state = undo.state === "paused" ? "paused" : "queued";
    db().prepare("UPDATE audio_jobs SET state = ?, created_at = ?, error = NULL WHERE book_id = ?").run(state, undo.createdAt, bookId);
    void pump();
  } else if (op === "dismiss" && job.state === "failed") {
    db().prepare("UPDATE audio_jobs SET state = 'cancelled' WHERE book_id = ?").run(bookId);
  } else if (op === "undismiss" && job.state === "cancelled") {
    db().prepare("UPDATE audio_jobs SET state = 'failed' WHERE book_id = ?").run(bookId);
  }
  return undefined;
}

// --- availability badges -------------------------------------------------------------------------

const LEND_ONLY = new Set(["borrowable", "printdisabled"]);

function badgesFor(row: Pick<Row, "id"> & Partial<Row>, opts: { job?: JobRow; waiting?: string[]; epubs?: Set<string>; access?: string } = {}): Badge[] {
  const id = row.id;
  const out: Badge[] = [];
  const job = opts.job ?? jobRow(id);
  if (job?.state === "running") out.push({ text: "Narrating now", tone: "violet" });
  else if (job?.state === "queued" || job?.state === "paused") {
    const at = (opts.waiting ?? waitingOrder()).indexOf(id) + 1;
    out.push({ text: `${job.state === "paused" ? "Paused" : "In the queue"} · #${at}`, tone: "gold" });
  } else if (job?.state === "failed") out.push({ text: "Needs attention", tone: "danger" });
  else if (job?.state === "done") out.push({ text: `Narrated · ${voiceName(job.model)}`, tone: "ok" });

  const epub = opts.epubs ? opts.epubs.has(id) : hasEpub(id);
  if (!epub && getVolume(id)) {
    out.push({ text: "Manga · read, not narrated", tone: "none" });
    return out;
  }
  if (epub) {
    const source = textSource(id);
    out.push({ text: source?.kind === "archive" ? "Text in · Internet Archive copy" : source?.kind === "free" ? "Text in · free edition" : "Your EPUB is in", tone: "ok" });
    return out;
  }
  const edition = linkedEdition(id);
  if (edition) {
    out.push({ text: `Free edition · ${freeLabel(edition).short}`, tone: "gold" });
    return out;
  }
  const access = opts.access ?? knownAccess(id);
  const found = knownCandidates(id);
  if (found && row.title && row.authors) {
    const book = asBook(row as Row);
    const good = found.filter((c) => scoreCandidate(book, c).level !== "unlikely").length;
    if (found.length) {
      out.push({ text: `${found.length} ${found.length === 1 ? "copy" : "copies"} on Internet Archive`, tone: "violet" });
      if (!good) out.push({ text: "no good match", tone: "none" });
    } else out.push({ text: "Nothing online — upload", tone: "none" });
    return out;
  }
  if (access === "public") out.push({ text: "Public domain · free edition likely", tone: "gold" });
  else if (access && LEND_ONLY.has(access)) out.push({ text: "Lend-only on Internet Archive", tone: "none" });
  else out.push({ text: "Looks online when picked", tone: "none" });
  return out;
}

function pickRank(badges: Badge[]): number {
  const first = badges[0]?.text ?? "";
  if (first.startsWith("Your EPUB") || first.startsWith("Text in")) return 0;
  if (first.startsWith("Free edition") || first.startsWith("Public domain")) return 1;
  if (first.includes("on Internet Archive")) return badges.some((b) => b.text === "no good match") ? 3 : 2;
  if (first.startsWith("Nothing online")) return 4;
  return 5;
}

/** Books on the shelves that have no audio yet, the easiest to narrate first. */
export function picks(limit = 8): SearchItem[] {
  const rows = db()
    .prepare(
      `SELECT books.id, books.title, books.subtitle, books.authors, books.cover_url, books.published, shelf.status
       FROM shelf JOIN books ON books.id = shelf.book_id ORDER BY COALESCE(shelf.progress_at, shelf.added_at) DESC`,
    )
    .all() as Row[];
  const jobs = new Map(jobRows().map((j) => [j.book_id, j]));
  const epubs = epubIds();
  const waiting = waitingOrder();
  return rows
    .filter((row) => {
      const job = jobs.get(row.id);
      return (!job || job.state === "cancelled") && !listTracks(row.id).length;
    })
    .map((row) => {
      const badges = badgesFor(row, { job: jobs.get(row.id), epubs, waiting });
      const item: SearchItem = { ...toStudio(row), badges, manga: badges.some((b) => b.text.startsWith("Manga")), local: true };
      return { item, rank: pickRank(badges), shelf: SHELF_ORDER.indexOf(row.status ?? "library") };
    })
    .filter(({ item }) => !item.manga)
    .sort((a, b) => a.rank - b.rank || a.shelf - b.shelf)
    .slice(0, limit)
    .map(({ item }) => item);
}

// --- search ------------------------------------------------------------------------------------

function tokens(text: string): string[] {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[’']/g, "")
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

function sameBookKey(title: string, author: string): string {
  return `${tokens(title.split(/[:(]/)[0]).join(" ")}|${tokens(author.split(",")[0]).pop() ?? ""}`;
}

/** Every book the studio knows about: on a shelf, or with audio, a text or manga pages. */
function libraryIds(): string[] {
  const ids = new Set<string>();
  for (const r of db().prepare("SELECT book_id FROM shelf").all() as { book_id: string }[]) ids.add(r.book_id);
  for (const r of jobRows()) if (r.state !== "cancelled" || hasEpub(r.book_id)) ids.add(r.book_id);
  for (const id of epubIds()) ids.add(id);
  for (const id of booksWithManga().keys()) ids.add(id);
  return [...ids];
}

/** The owner's own books whose title or author starts with the words typed. Instant. */
export function searchLocal(query: string): SearchItem[] {
  const q = tokens(query);
  if (!q.length) return [];
  const rows = [...storedBooks(libraryIds()).values()];
  const lower = query.trim().toLowerCase();
  const epubs = epubIds();
  const waiting = waitingOrder();
  return rows
    .filter((row) => {
      const words = tokens(`${row.title} ${(JSON.parse(row.authors) as string[]).join(" ")}`);
      return q.every((t) => words.some((w) => w.startsWith(t)));
    })
    .sort((a, b) => Number(!a.title.toLowerCase().startsWith(lower)) - Number(!b.title.toLowerCase().startsWith(lower)) || Number(!a.status) - Number(!b.status) || a.title.localeCompare(b.title))
    .slice(0, 8)
    .map((row) => {
      const badges = badgesFor(row, { epubs, waiting });
      return { ...toStudio(row), badges, manga: badges.some((b) => b.text.startsWith("Manga")), local: true };
    });
}

/** Google Books and Open Library, for books not on the shelves yet. */
export async function searchCatalogue(query: string): Promise<{ items: SearchItem[]; notices: string[] }> {
  const { books, notices } = await searchBooks(query);
  const epubs = epubIds();
  const waiting = waitingOrder();
  const items = books.slice(0, 12).map((book) => {
    const row: Row = { id: book.id, title: book.title, subtitle: book.subtitle ?? null, authors: JSON.stringify(book.authors), cover_url: book.coverUrl ?? null, published: book.published ?? null, status: shelfStatus(book.id) };
    const badges = badgesFor(row, { epubs, waiting, access: book.ebookAccess });
    return { ...toStudio(row), badges, manga: badges.some((b) => b.text.startsWith("Manga")), local: false };
  });
  return { items, notices };
}

export { sameBookKey };

// --- text options for one book -------------------------------------------------------------------

const timed = <T,>(work: Promise<T>, ms: number) =>
  Promise.race([work, new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), ms))]);

export async function textOptions(bookId: string, refresh = false): Promise<TextOptions> {
  const book = await loadBook(bookId);
  if (!book) throw new Error("That book could not be found.");
  const job = jobBrief(bookId);
  const tracks = listTracks(bookId);
  const source = textSource(bookId);
  let existing: TextOptions["existing"];
  if (hasEpub(bookId)) {
    const bytes = fs.statSync(epubPath(bookId)).size;
    existing = { ...(source ?? { kind: "unknown", label: "The EPUB kept on the server", short: "the EPUB on the server" }), bytes };
  }

  let archiveFailed = false;
  const [edition, found] = await Promise.all([
    timed(findFreeEdition(book).catch(() => undefined), 20_000),
    timed(
      findUploadCandidates(book, refresh).catch(() => {
        archiveFailed = true;
        return undefined;
      }),
      45_000,
    ),
  ]);
  if (found === undefined && !knownCandidates(bookId)) archiveFailed = true;

  const failedItem = job.state === "failed" && source?.kind === "archive" ? source.itemId : undefined;
  const cleanFree = edition?.clean;
  const candidates: Candidate[] = cleanFree
    ? []
    : rankCandidates((found ?? knownCandidates(bookId) ?? []).map((c) => scoreCandidate(book, c, c.id === failedItem))).map((c) => ({
        id: c.id,
        title: c.title,
        creator: c.creator,
        language: languageName(c.language),
        downloads: c.downloads,
        bytes: c.bytes,
        textBytes: c.textBytes,
        fromScans: c.fromScans,
        pageUrl: c.pageUrl,
        level: c.level,
        score: c.score,
        reasons: c.reasons,
        preview: c.preview,
        current: Boolean(existing && source?.kind === "archive" && source.itemId === c.id),
      }));

  return {
    book: studioBook(book),
    job,
    narrated: tracks.length ? { voice: jobRow(bookId)?.model, tracks: tracks.length } : undefined,
    existing,
    free: edition ? { ...freeLabel(edition), title: edition.label, pageUrl: edition.pageUrl, clean: edition.clean } : undefined,
    access: knownAccess(bookId),
    candidates,
    archiveFailed: archiveFailed && !cleanFree,
    manga: Boolean(getVolume(bookId)) && !existing,
  };
}

// --- starting a narration --------------------------------------------------------------------------

async function fetchText(book: Book, choice: SourceChoice): Promise<{ epub: Buffer; source: TextSource }> {
  if (choice.kind === "existing") {
    if (!hasEpub(book.id)) throw new Error("There is no EPUB on the server for this book any more.");
    const epub = fs.readFileSync(epubPath(book.id));
    return { epub, source: textSource(book.id) ?? { kind: "unknown", label: "The EPUB kept on the server", short: "the EPUB on the server" } };
  }
  if (choice.kind === "free") {
    const edition = linkedEdition(book.id) ?? (await findFreeEdition(book));
    if (!edition) throw new Error("This book has no free edition.");
    const epub = await downloadFreeEdition(book);
    const names = freeLabel(edition);
    return { epub, source: { kind: "free", label: names.label, short: names.short, downloadedBytes: epub.length } };
  }
  const candidate = knownCandidates(book.id)?.find((c) => c.id === choice.itemId);
  const epub = await downloadUpload(choice.itemId);
  return {
    epub,
    source: {
      kind: "archive",
      label: `Internet Archive · “${candidate?.title ?? choice.itemId}”`,
      short: "an Internet Archive copy",
      itemId: choice.itemId,
      downloadedBytes: candidate?.bytes,
    },
  };
}

/** Counts the text, and refuses one that is copy-protected or has almost nothing in it. */
async function measure(epub: Buffer, source: TextSource): Promise<TextSource> {
  const text = await readEpubText(epub).catch(() => undefined);
  if (text?.drm) throw new Error("That EPUB is copy-protected (DRM), so it can’t be narrated.");
  if (text && text.chars < 3000) throw new Error(`That copy holds almost no text (${text.chars} characters), so there is nothing to narrate. Try another copy.`);
  return { ...source, keptBytes: epub.length, chapters: text ? chapterCount(text) : undefined, chars: text?.chars };
}

function facts(bookId: string, title: string, source: TextSource, updated: boolean): StartFacts {
  const job = jobRow(bookId);
  const waiting = waitingOrder();
  return {
    ok: true,
    title,
    downloadedBytes: source.downloadedBytes,
    keptBytes: source.keptBytes ?? 0,
    chapters: source.chapters,
    chars: source.chars,
    state: job?.state ?? "queued",
    position: job?.state === "running" ? 0 : waiting.indexOf(bookId) + 1,
    updated,
    source: source.short,
  };
}

/**
 * Fetch the chosen text, keep it as the book's EPUB and queue it in the chosen voice: first in
 * line or last. A book already waiting keeps its place unless told otherwise.
 */
export async function startNarration(bookId: string, choice: SourceChoice, voice: TtsModel, place?: Place): Promise<StartFacts> {
  const book = await loadBook(bookId);
  if (!book) throw new Error("That book could not be found.");
  const before = jobRow(bookId);
  if (before?.state === "running") throw new Error("It is narrating right now. Remove it from the queue first, then start it again.");
  const waiting = before?.state === "queued" || before?.state === "paused";
  const fetched = await fetchText(book, choice);
  const source = await measure(fetched.epub, fetched.source);
  createJob(bookId, fetched.epub, voice);
  if (place || !waiting) placeJob(bookId, place ?? "end");
  saveSource(bookId, source);
  void pump();
  return facts(bookId, book.title, source, waiting);
}

/** Keep the chosen text as the book's EPUB without narrating it (the Library's "Use this copy"). */
export async function attachText(bookId: string, choice: Exclude<SourceChoice, { kind: "existing" }>): Promise<TextSource> {
  const book = await loadBook(bookId);
  if (!book) throw new Error("That book could not be found.");
  const fetched = await fetchText(book, choice);
  const source = await measure(fetched.epub, fetched.source);
  fs.mkdirSync(path.dirname(epubPath(bookId)), { recursive: true });
  fs.writeFileSync(epubPath(bookId), fetched.epub);
  saveSource(bookId, source);
  return source;
}

/**
 * An EPUB or PDF uploaded from the owner's computer: a PDF is first turned into a text EPUB
 * (pdf-to-epub.ts; locked or scanned PDFs are refused with a PdfRefused error). Checked, kept,
 * and (unless `narrate` is false) queued in the voice and place given.
 */
export async function acceptUpload(
  bookId: string,
  file: Buffer,
  fileName: string,
  opts: { narrate: boolean; voice: TtsModel; place?: Place },
): Promise<StartFacts> {
  const book = await loadBook(bookId);
  if (!book) throw new Error("That book could not be found.");
  const before = jobRow(bookId);
  if (opts.narrate && before?.state === "running") throw new Error("It is narrating right now. Remove it from the queue first, then start it again.");
  const waiting = before?.state === "queued" || before?.state === "paused";
  let epub = file;
  let source: TextSource;
  if (isPdf(file)) {
    const converted = await pdfToEpub(file, { title: book.title, author: book.authors.join(", "), id: bookId });
    epub = converted.epub;
    source = await measure(epub, { kind: "upload", label: `Your PDF · ${fileName}`, short: "your PDF", downloadedBytes: file.length });
    // One big file cut at its headings: the headings are the chapters.
    if (converted.chapters >= 2) source.chapters = converted.chapters;
  } else {
    source = await measure(epub, { kind: "upload", label: `Your EPUB · ${fileName}`, short: "your EPUB", downloadedBytes: epub.length });
  }
  if (opts.narrate) {
    createJob(bookId, epub, opts.voice);
    if (opts.place || !waiting) placeJob(bookId, opts.place ?? "end");
    void pump();
  } else {
    fs.mkdirSync(path.dirname(epubPath(bookId)), { recursive: true });
    fs.writeFileSync(epubPath(bookId), epub);
  }
  saveSource(bookId, source);
  return facts(bookId, book.title, source, waiting);
}

// --- the queue rail ---------------------------------------------------------------------------------

function manifestOf(job: JobRow): ManifestTrack[] {
  if (!job.manifest) return [];
  try {
    return (JSON.parse(job.manifest) as { tracks: ManifestTrack[] }).tracks ?? [];
  } catch {
    return [];
  }
}

/** Characters left to narrate: from the job's plan when it has one, else from the text, else a typical novel. */
function charsLeft(job: JobRow): number {
  const tracks = manifestOf(job);
  if (tracks.length) return Math.max(0, tracks.reduce((s, t) => s + t.chars - t.done_chars, 0));
  return textSource(job.book_id)?.chars ?? TYPICAL_CHARS;
}

/** Who narrates: the Mac over SSH, or the owner's laptop (`pnpm narrate --watch`), and whether it is there. */
export function narratorState(): Narrator {
  const laptop = narratedFromLaptop();
  const seenAt = getSetting("narrator_seen") ?? undefined;
  return {
    laptop,
    host: getSetting("tts_host") ?? "mac-mini",
    live: laptop && Date.now() - Date.parse(seenAt ?? "1970-01-01") < 3 * 60_000,
    seenAt,
    problem: pumpProblem(),
  };
}

export function rail(): Rail {
  const jobs = jobRows();
  const books = storedBooks(jobs.map((j) => j.book_id));
  const book = (id: string) => {
    const row = books.get(id);
    return row ? toStudio(row) : { id, title: "Unknown book", author: "", color: bookColor(id) };
  };
  const narrator = narratorState();
  const { laptop, live } = narrator;

  const item = (job: JobRow, startsIn: number | null): RailItem => {
    const status = audioStatus(job.book_id);
    const tracks = manifestOf(job);
    const est = voiceMinutes(job.model, charsLeft(job));
    return {
      book: book(job.book_id),
      voice: job.model,
      state: job.state,
      percent: status.percent,
      tracksReady: status.tracksReady,
      tracksTotal: status.tracksTotal,
      chapter: tracks.find((t) => t.status === "running")?.title,
      minutesLeft: status.minutesLeft ?? (job.state === "running" ? Math.ceil(est) : undefined),
      estMinutes: est,
      startsIn,
      source: textSource(job.book_id)?.short,
      error: job.error ?? undefined,
    };
  };

  const runningJob = jobs.find((j) => j.state === "running");
  const running = runningJob ? item(runningJob, 0) : null;
  // When nothing is narrating, the next book starts at once, unless the laptop is the narrator and is away.
  let clock: number | null = running ? (running.minutesLeft ?? running.estMinutes) : laptop && !live ? null : 0;
  const queue: RailItem[] = [];
  for (const job of jobs.filter((j) => j.state === "queued" || j.state === "paused")) {
    if (job.state === "paused") {
      queue.push(item(job, null));
      continue;
    }
    const entry = item(job, clock);
    queue.push(entry);
    if (clock !== null) clock += entry.estMinutes;
  }
  const failed = jobs
    .filter((j) => j.state === "failed")
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
    .map((j) => item(j, null));
  const done: DoneItem[] = jobs
    .filter((j) => j.state === "done")
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
    .slice(0, 6)
    .map((j) => {
      const tracks = listTracks(j.book_id);
      return {
        book: book(j.book_id),
        voice: j.model,
        tracks: tracks.length,
        seconds: tracks.reduce((s, t) => s + t.seconds, 0),
        firstTrack: tracks[0]?.index,
        updatedAt: j.updated_at,
      };
    });
  return {
    narrator,
    running,
    queue,
    failed,
    done,
  };
}

/** How many books are narrating or waiting, for the Narrate tab. */
export function pipelineCount(): number {
  return (db().prepare("SELECT COUNT(*) AS n FROM audio_jobs WHERE state IN ('queued', 'running', 'paused')").get() as { n: number }).n;
}

// --- the library -------------------------------------------------------------------------------------

function libraryItem(row: Row, job: JobRow | undefined, waiting: string[], epubs: Set<string>): LibraryItem {
  const id = row.id;
  const tracks = listTracks(id);
  let audio: LibraryItem["audio"] = { state: "none", label: "No audio", tone: "none", tracks: tracks.length };
  if (job?.state === "running") audio = { state: "running", label: `Narrating · ${audioStatus(id).percent}%`, tone: "violet", percent: audioStatus(id).percent, voice: job.model, tracks: tracks.length };
  else if (job?.state === "queued" || job?.state === "paused")
    audio = { state: job.state, label: `${job.state === "paused" ? "Paused" : "In the queue"} · #${waiting.indexOf(id) + 1}`, tone: "gold", voice: job.model, tracks: tracks.length };
  else if (job?.state === "failed") audio = { state: "failed", label: "Needs attention", tone: "danger", voice: job.model, tracks: tracks.length };
  else if (tracks.length) audio = { state: "done", label: job ? `Narrated · ${voiceName(job.model)}` : "Narrated", tone: "ok", voice: job?.model, tracks: tracks.length };
  const hasText = epubs.has(id);
  const source = hasText ? textSource(id) : undefined;
  const volume = getVolume(id);
  return {
    book: toStudio(row),
    audio,
    text: hasText ? { label: source?.kind === "archive" ? "Internet Archive copy" : source?.kind === "free" ? "Free edition" : source?.kind === "upload" ? (source.label.startsWith("Your PDF") ? "Your PDF" : "Your EPUB") : "EPUB on the server", kind: source?.kind ?? "unknown" } : null,
    hasEpub: hasText,
    freeKnown: Boolean(linkedEdition(id)),
    manga: volume ? { direction: volume.direction, pages: volume.pages.length, page: volume.page, opened: Boolean(volume.pageAt) } : undefined,
  };
}

export function library(): LibraryItem[] {
  const rows = storedBooks(libraryIds());
  const jobs = new Map(jobRows().map((j) => [j.book_id, j]));
  const waiting = waitingOrder();
  const epubs = epubIds();
  return [...rows.values()].map((row) => libraryItem(row, jobs.get(row.id), waiting, epubs)).sort((a, b) => a.book.title.localeCompare(b.book.title));
}

export function libraryCount(): number {
  return storedBooks(libraryIds()).size;
}

export async function bookDetail(bookId: string): Promise<BookDetail | undefined> {
  let row = storedBooks([bookId]).get(bookId);
  if (!row) {
    const book = await loadBook(bookId).catch(() => undefined);
    if (!book) return undefined;
    row = storedBooks([bookId]).get(bookId);
    if (!row) return undefined;
  }
  const item = libraryItem(row, jobRow(bookId), waitingOrder(), epubIds());
  const tracks = listTracks(bookId);
  const edition = linkedEdition(bookId);
  const volume = getVolume(bookId);
  return {
    item,
    seconds: tracks.reduce((s, t) => s + t.seconds, 0),
    firstTrack: tracks[0]?.index,
    firstTrackTitle: tracks[0]?.title,
    source: item.hasEpub ? textSource(bookId) : undefined,
    free: edition ? { label: freeLabel(edition).label, pageUrl: edition.pageUrl } : undefined,
    access: knownAccess(bookId),
    mangaFile: volume ? { name: volume.fileName, bytes: volume.bytes, format: volume.format } : undefined,
  };
}
