import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import zlib from "node:zlib";
import yauzl, { type Entry, type ZipFile } from "yauzl";
import { DATA_DIR, db } from "./db";
import type { Book } from "./types";

/**
 * EPUBs that Internet Archive members uploaded themselves, for books still under copyright that
 * have no free edition. They are open to download (unlike the Archive's own lending copies, which
 * are borrow-only and never fetched here), but usually not licensed. The owner of this personal app
 * chose to use them; each is still picked, or at least confirmed, by pressing Narrate.
 *
 * Found by Internet Archive's search, ranked by how well the title matches, then English first,
 * then downloads. The best one is "linked" to the book; the rest are offered on its Admin page.
 *
 * Most such EPUBs were made by Internet Archive itself from an uploaded PDF or scan: every page's
 * picture plus the text read from it. Those are kept only when that text is readable English
 * (checked on a sample of the item's plain text), and the pictures are dropped after the download,
 * so a 150 MB file becomes a text EPUB of a few hundred kilobytes.
 */
export type ArchiveUpload = {
  id: string;
  title: string;
  creator?: string;
  language?: string;
  downloads: number;
  /** The EPUB's file name inside the item, and its download size. */
  file: string;
  bytes: number;
  /** Made by Internet Archive from page pictures, not uploaded as an EPUB. */
  fromScans: boolean;
  pageUrl: string;
};

const HEADERS = { "User-Agent": "Bookly/0.1 (personal book app)" };
const RECHECK_MS = 7 * 86_400_000;
/** The download, pictures and all; what is kept is far smaller. */
const MAX_DOWNLOAD_BYTES = 400 * 1024 * 1024;
/** What is kept: the text of a long novel is a few megabytes. */
const MAX_TEXT_BYTES = 40 * 1024 * 1024;
const LENDING = /^(inlibrary|printdisabled|lendinglibrary|internetarchivebooks)$/i;
const TABLE = `
CREATE TABLE IF NOT EXISTS archive_uploads (
  book_id    TEXT PRIMARY KEY,
  items      TEXT NOT NULL,
  checked_at TEXT NOT NULL
);`;

const holder = globalThis as unknown as { booklyArchiveTable?: boolean };
function table() {
  if (!holder.booklyArchiveTable) {
    db().exec(TABLE);
    holder.booklyArchiveTable = true;
  }
  return db();
}

const STOP = new Set(["the", "a", "an", "of", "and", "or", "in", "on", "to", "book", "books", "series", "vol", "volume", "epub", "pdf", "ebook", "edition", "org", "com", "www", "zz", "bookzz", "libgen"]);

function words(text: string): string[] {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((w) => w && !STOP.has(w));
}

/** 0 when the main title's words are not all there; otherwise the share of words the two titles have in common. */
function titleScore(book: Book, itemTitle: string, authorWords: Set<string>): number {
  const main = words(book.title.split(/[:(\[]/)[0]);
  const all = new Set([...words(`${book.title} ${book.subtitle ?? ""}`)]);
  const item = new Set(words(itemTitle).filter((w) => !authorWords.has(w)));
  if (!main.length || !main.every((w) => item.has(w))) return 0;
  const shared = [...item].filter((w) => all.has(w)).length;
  return shared / new Set([...all, ...item]).size;
}

async function getJson<T>(url: string, timeout = 10_000): Promise<T | undefined> {
  const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(timeout) });
  return res.ok ? ((await res.json()) as T) : undefined;
}

type SearchDoc = { identifier: string; title?: string | string[]; creator?: string | string[]; language?: string | string[]; downloads?: number };
type Metadata = {
  metadata?: { collection?: string | string[]; "access-restricted-item"?: string | boolean };
  files?: { name: string; size?: string; format?: string; source?: string }[];
};

const first = (value?: string | string[]) => (Array.isArray(value) ? value[0] : value);

// The most common English words; in English prose they are well over a fifth of all words.
const COMMON = new Set(
  "the of and to a in that it is was he for on are as with his they i at be this have from or one had by but not what all were we when your can said there use an each which she do how their if will up other about out many then them these so some her would make like him into has look two more go see no way could my than been who its now people did get come made may part over".split(" "),
);

/** Whether text read from page pictures is English, judged on a sample from the middle of the book. */
async function readsAsEnglish(id: string, file: string, size: number): Promise<boolean> {
  const start = size > 160_000 ? Math.floor(size / 2) : 0;
  const res = await fetch(`https://archive.org/download/${encodeURIComponent(id)}/${encodeURIComponent(file)}`, {
    headers: { ...HEADERS, Range: `bytes=${start}-${start + 30_000}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) return false;
  const tokens = (await res.text()).toLowerCase().match(/[a-z']+/g) ?? [];
  return tokens.length >= 200 && tokens.filter((t) => COMMON.has(t)).length / tokens.length >= 0.2;
}

/**
 * The item's downloadable EPUB, or undefined if the item is restricted, a lending copy, has none,
 * or has only one made from pages whose text did not read as English.
 */
async function epubOf(id: string): Promise<{ file: string; bytes: number; fromScans: boolean } | undefined> {
  const meta = await getJson<Metadata>(`https://archive.org/metadata/${encodeURIComponent(id)}`, 8_000).catch(() => undefined);
  if (!meta?.files || String(meta.metadata?.["access-restricted-item"]) === "true") return undefined;
  if ([meta.metadata?.collection ?? []].flat().some((c) => LENDING.test(c))) return undefined;
  const epubs = meta.files.filter((f) => /\.epub$/i.test(f.name) && !/_encrypted|_lcp/i.test(f.name));
  // An EPUB the member uploaded is real text; one Internet Archive made is text read from pictures.
  const epub = epubs.find((f) => f.source === "original") ?? epubs[0];
  if (!epub) return undefined;
  const fromScans = epub.source !== "original";
  if (fromScans) {
    const text = meta.files.find((f) => /_djvu\.txt$/i.test(f.name));
    if (!text || !(await readsAsEnglish(id, text.name, Number(text.size ?? 0)).catch(() => false))) return undefined;
  }
  return { file: epub.name, bytes: Number(epub.size ?? 0), fromScans };
}

async function search(book: Book): Promise<ArchiveUpload[]> {
  const main = words(book.title.split(/[:(\[]/)[0]);
  if (!main.length) return [];
  const query = `title:(${main.join(" ")}) AND mediatype:texts AND format:EPUB AND NOT collection:(inlibrary OR printdisabled OR lendinglibrary)`;
  const params = new URLSearchParams({ q: query, rows: "25", output: "json" });
  for (const field of ["identifier", "title", "creator", "language", "downloads"]) params.append("fl[]", field);
  params.append("sort[]", "downloads desc");
  const data = await getJson<{ response?: { docs?: SearchDoc[] } }>(`https://archive.org/advancedsearch.php?${params}`);

  const authorWords = new Set(book.authors.flatMap(words));
  const ranked = (data?.response?.docs ?? [])
    .map((doc) => ({ doc, score: titleScore(book, first(doc.title) ?? doc.identifier, authorWords) }))
    .filter(({ score }) => score > 0)
    .map(({ doc, score }) => {
      const language = first(doc.language);
      const english = !language || /^(en|eng|english)$/i.test(language);
      return { doc, rank: score + (english ? 0.3 : 0), language };
    })
    .sort((a, b) => b.rank - a.rank || (b.doc.downloads ?? 0) - (a.doc.downloads ?? 0))
    .slice(0, 6);

  const found: ArchiveUpload[] = [];
  for (const { doc, language } of ranked) {
    const epub = await epubOf(doc.identifier);
    if (!epub || epub.bytes > MAX_DOWNLOAD_BYTES) continue;
    found.push({
      id: doc.identifier,
      title: first(doc.title) ?? doc.identifier,
      creator: first(doc.creator),
      language,
      downloads: doc.downloads ?? 0,
      file: epub.file,
      bytes: epub.bytes,
      fromScans: epub.fromScans,
      pageUrl: `https://archive.org/details/${encodeURIComponent(doc.identifier)}`,
    });
  }
  return found;
}

/** The uploads already found for a book, without looking anything up. The first is the linked one. */
export function knownUploads(bookId: string): ArchiveUpload[] | undefined {
  const row = table().prepare("SELECT items FROM archive_uploads WHERE book_id = ?").get(bookId) as { items: string } | undefined;
  return row ? (JSON.parse(row.items) as ArchiveUpload[]) : undefined;
}

/** Looked up once and kept; looked up again after a week, as uploads come and go. */
export async function findUploads(book: Book): Promise<ArchiveUpload[]> {
  const row = table().prepare("SELECT items, checked_at FROM archive_uploads WHERE book_id = ?").get(book.id) as { items: string; checked_at: string } | undefined;
  if (row && Date.now() - Date.parse(row.checked_at) < RECHECK_MS) return JSON.parse(row.items) as ArchiveUpload[];
  const items = await search(book);
  table()
    .prepare(
      `INSERT INTO archive_uploads (book_id, items, checked_at) VALUES (?, ?, ?)
       ON CONFLICT(book_id) DO UPDATE SET items = excluded.items, checked_at = excluded.checked_at`,
    )
    .run(book.id, JSON.stringify(items), new Date().toISOString());
  return items;
}

// --- download -------------------------------------------------------------------------------

const PICTURE = /\.(jpe?g|png|gif|webp|bmp|tiff?)$/i;
// Internet Archive's own notes in the EPUBs it makes: the notice page, and a line on badly read pages.
const NOTICE_PAGE = /(^|\/)notice\.x?html?$/i;
const ACCURACY_NOTE = /<(p|div|span)\b[^>]*>[^<]*estimated to be only[^<]*accurate[^<]*<\/\1>/gi;

async function readEntry(zip: ZipFile, entry: Entry, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of (await zip.openReadStreamPromise(entry)) as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > limit) throw new Error("That EPUB holds more text than any book.");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** A zip with every entry stored uncompressed, in the given order (an EPUB's "mimetype" first). */
function writeZip(entries: { name: string; data: Buffer }[]): Buffer {
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nameBytes = Buffer.from(name, "utf8");
    const crc = zlib.crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // names in UTF-8
    local.writeUInt16LE(0, 8); // stored
    local.writeUInt32LE(0, 10); // time and date
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt32LE(0, 12);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    parts.push(local, nameBytes, data);
    directory.push(central, nameBytes);
    offset += local.length + nameBytes.length + data.length;
  }
  const size = directory.reduce((sum, b) => sum + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(size, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, ...directory, end]);
}

/**
 * The EPUB with its pictures emptied (kept as empty files, so the book's list of contents still
 * holds) and Internet Archive's notes taken out: only the words are needed to narrate it.
 */
async function textOnly(file: string): Promise<Buffer> {
  const zip = await yauzl.openPromise(file, { autoClose: false, validateEntrySizes: true });
  try {
    const kept: { name: string; data: Buffer }[] = [];
    let total = 0;
    for await (const entry of zip.eachEntry()) {
      const name = entry.fileName;
      if (name.endsWith("/") || yauzl.validateFileName(name) !== null) continue;
      if (/(^|\/)(rights\.xml|license\.lcpl)$/i.test(name)) throw new Error("That EPUB is copy-protected (DRM), so it cannot be narrated.");
      if (PICTURE.test(name)) {
        kept.push({ name, data: Buffer.alloc(0) });
        continue;
      }
      let data = await readEntry(zip, entry, MAX_TEXT_BYTES - total);
      if (/\.opf$/i.test(name)) {
        // The standard type for EPUB pages; Internet Archive writes text/html, which some readers skip.
        data = Buffer.from(data.toString("utf8").replace(/media-type="text\/html"/g, 'media-type="application/xhtml+xml"'), "utf8");
      } else if (/\.x?html?$/i.test(name)) {
        const html = data.toString("utf8");
        data = Buffer.from(NOTICE_PAGE.test(name) ? html.replace(/<body\b[^>]*>[\s\S]*<\/body>/i, "<body></body>") : html.replace(ACCURACY_NOTE, ""), "utf8");
      }
      total += data.length;
      kept.push({ name, data });
    }
    const mimetype = kept.findIndex((e) => e.name === "mimetype");
    if (mimetype > 0) kept.unshift(...kept.splice(mimetype, 1));
    return writeZip(kept);
  } finally {
    await zip.close();
  }
}

/**
 * Download one upload's EPUB and keep its text. The item is checked again here (never a URL from
 * the page): open, not a lending copy, an EPUB from archive.org, and not copy-protected.
 */
export async function downloadUpload(id: string): Promise<Buffer> {
  if (!/^[A-Za-z0-9._-]+$/.test(id)) throw new Error("Unexpected Internet Archive item.");
  const epub = await epubOf(id);
  if (!epub) throw new Error("That Internet Archive item no longer offers a readable EPUB.");
  if (epub.bytes > MAX_DOWNLOAD_BYTES) throw new Error("That EPUB is larger than 400 MB.");
  const url = `https://archive.org/download/${encodeURIComponent(id)}/${encodeURIComponent(epub.file)}`;
  const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(10 * 60_000) });
  if (!res.ok || !res.body) throw new Error(`The download failed (${res.status}).`);
  if (!/(^|\.)archive\.org$/i.test(new URL(res.url).hostname)) throw new Error("The download was sent somewhere unexpected.");

  // To a file first: the download can be hundreds of megabytes of pictures.
  const dir = path.join(DATA_DIR, "tmp");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `archive-${crypto.randomBytes(8).toString("hex")}.epub`);
  try {
    let size = 0;
    const counted = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        size += chunk.length;
        done(size > MAX_DOWNLOAD_BYTES ? new Error("That EPUB is larger than 400 MB.") : null, chunk);
      },
    });
    await pipeline(Readable.fromWeb(res.body as import("node:stream/web").ReadableStream), counted, fs.createWriteStream(file));
    const head = Buffer.alloc(2);
    const fd = fs.openSync(file, "r");
    fs.readSync(fd, head, 0, 2, 0);
    fs.closeSync(fd);
    if (head[0] !== 0x50 || head[1] !== 0x4b) throw new Error("That file is not an EPUB.");
    return await textOnly(file);
  } finally {
    fs.rmSync(file, { force: true });
  }
}
