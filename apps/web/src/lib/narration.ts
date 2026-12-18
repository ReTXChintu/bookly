import fs from "node:fs";
import path from "node:path";
import { audioStatus, createJob, listJobs, narratedFromLaptop, type AudioStatus, type TtsModel } from "./audio";
import { listShelf, loadBook } from "./books";
import { DATA_DIR, getSetting } from "./db";
import { downloadUpload, findUploads, knownUploads, type ArchiveUpload } from "./archive-uploads";
import { downloadFreeEdition, findFreeEdition, knownAccess, linkedEdition, type FreeEdition } from "./free-editions";
import type { Book } from "./types";

/**
 * Everything the Narration page shows: what is narrating, the queue in order, books ready to
 * narrate (an uploaded EPUB, a free edition, or an Internet Archive member's upload linked to a
 * book on the shelves), and what is done.
 * Nothing narrates unless the reader presses Narrate.
 */
export type NarrationItem = { book: Book; status: AudioStatus };
export type ReadyItem = { book: Book; from: "upload" | "free" | "archive"; edition?: FreeEdition; upload?: ArchiveUpload };

export type Narration = {
  /** "laptop": narrated when `pnpm narrate` runs on the owner's computer. */
  fromLaptop: boolean;
  host: string;
  /** When `pnpm narrate` last checked in, if it ever did. */
  laptopSeenAt?: string;
  /** It checked in within the last three minutes: it is running now. */
  laptopLive: boolean;
  running: NarrationItem[];
  queue: NarrationItem[];
  ready: ReadyItem[];
  done: NarrationItem[];
  failed: NarrationItem[];
};

/** At most this many shelf books are looked up for a free edition per page view; the rest follow next time. */
const LOOKUPS_PER_VIEW = 6;

function uploadedEpubs(): Set<string> {
  const dir = path.join(DATA_DIR, "epubs");
  return new Set(fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(".epub")).map((f) => f.slice(0, -5)) : []);
}

export async function narrationOverview(): Promise<Narration> {
  const jobs = listJobs();
  const books = new Map<string, Book>();
  const load = async (id: string) => books.get(id) ?? (await loadBook(id).then((b) => (b && books.set(id, b), b)).catch(() => undefined));

  const items = async (states: string[], order: "asc" | "desc") => {
    const picked = jobs.filter((job) => states.includes(job.state));
    if (order === "asc") picked.reverse(); // listJobs is newest first
    const out: NarrationItem[] = [];
    for (const job of picked) {
      const book = await load(job.bookId);
      if (book) out.push({ book, status: job });
    }
    return out;
  };

  const active = new Set(jobs.filter((job) => ["queued", "running", "paused", "done", "failed"].includes(job.state)).map((job) => job.bookId));
  const ready: ReadyItem[] = [];
  for (const id of uploadedEpubs()) {
    if (active.has(id)) continue;
    const book = await load(id);
    if (book) ready.push({ book, from: "upload" });
  }

  // For books on the shelves: a free edition (linked already, or worth a lookup: public domain, or
  // not known yet), else the best Internet Archive upload. Lookups are limited per view.
  let lookups = 0;
  const timed = <T,>(work: Promise<T>) => Promise.race([work, new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 12_000))]);
  for (const entry of listShelf()) {
    if (active.has(entry.id) || ready.some((r) => r.book.id === entry.id)) continue;
    let edition = linkedEdition(entry.id);
    const access = knownAccess(entry.id);
    if (!edition && (access === undefined || access === "public") && lookups < LOOKUPS_PER_VIEW) {
      lookups += 1;
      edition = await timed(findFreeEdition(entry).catch(() => undefined));
    }
    if (edition) {
      ready.push({ book: entry, from: "free", edition });
      continue;
    }
    let uploads = knownUploads(entry.id);
    if (!uploads && lookups < LOOKUPS_PER_VIEW) {
      lookups += 1;
      uploads = await timed(findUploads(entry).catch(() => undefined));
    }
    if (uploads?.[0]) ready.push({ book: entry, from: "archive", upload: uploads[0] });
  }

  return {
    fromLaptop: narratedFromLaptop(),
    host: getSetting("tts_host") ?? "mac-mini",
    laptopSeenAt: getSetting("narrator_seen") ?? undefined,
    laptopLive: Date.now() - Date.parse(getSetting("narrator_seen") ?? "1970-01-01") < 3 * 60_000,
    running: await items(["running"], "asc"),
    queue: await items(["queued", "paused"], "asc"),
    ready,
    done: await items(["done"], "desc"),
    failed: await items(["failed"], "desc"),
  };
}

/** Queue a book's free edition: downloaded on the server now, narrated when its turn comes. */
export async function queueFreeEdition(bookId: string, model: TtsModel): Promise<void> {
  const book = await loadBook(bookId);
  if (!book) throw new Error("Book not found.");
  const status = audioStatus(bookId);
  if (status.state === "queued" || status.state === "running" || status.state === "paused") return;
  createJob(bookId, await downloadFreeEdition(book), model);
}

/** Queue a book from one Internet Archive upload: downloaded on the server now, narrated when its turn comes. */
export async function queueArchiveUpload(bookId: string, itemId: string, model: TtsModel): Promise<void> {
  if (!(await loadBook(bookId))) throw new Error("Book not found.");
  const status = audioStatus(bookId);
  if (status.state === "queued" || status.state === "running" || status.state === "paused") return;
  createJob(bookId, await downloadUpload(itemId), model);
}
