import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import zlib from "node:zlib";
import yauzl, { type Entry, type ZipFile } from "yauzl";
import { DATA_DIR, db } from "./db";
import { middlePassage, openingPassage, readEpubText } from "./epub-text";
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

// --- every candidate, with how well it matches (the narration studio) -----------------------

/**
 * The studio shows every copy Internet Archive search finds for a book, not just the best one:
 * each with a match strength and the reasons for it, so the owner can see why a copy is likely or
 * not before picking it. Lending copies are still never listed.
 */
export type MatchLevel = "strong" | "possible" | "unlikely";
export type MatchReason = { text: string; good: 1 | 0 | -1 };
export type UploadCandidate = ArchiveUpload & {
  /** Size of the text Internet Archive read from the pages (its _djvu.txt): about what is kept. */
  textBytes?: number;
  /** For copies made from page scans: whether a sample of that text reads as English. */
  english?: boolean;
  /** A passage from the middle of the text, read while checking a copy made from scans. */
  preview?: string;
};
export type ScoredCandidate = UploadCandidate & { score: number; level: MatchLevel; reasons: MatchReason[] };

const CANDIDATES_TABLE = `
CREATE TABLE IF NOT EXISTS archive_candidates (
  book_id    TEXT PRIMARY KEY,
  items      TEXT NOT NULL,
  checked_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS archive_previews (
  item_id    TEXT PRIMARY KEY,
  body       TEXT NOT NULL,
  fetched_at TEXT NOT NULL
);`;
const candidateHolder = globalThis as unknown as { booklyCandidateTables?: boolean };
function candidateTables() {
  if (!candidateHolder.booklyCandidateTables) {
    db().exec(CANDIDATES_TABLE);
    candidateHolder.booklyCandidateTables = true;
  }
  return db();
}

/** At most this many search hits are looked at closely (one metadata request each, plus a text sample for scans). */
const INSPECT = 10;
const PREVIEW_EPUB_LIMIT = 5 * 1024 * 1024;

/** A stretch of the item's text from the middle of the book, or its start when the text is short. */
async function sampleText(id: string, file: string, size: number): Promise<string | undefined> {
  const start = size > 160_000 ? Math.floor(size / 2) : 0;
  const res = await fetch(`https://archive.org/download/${encodeURIComponent(id)}/${encodeURIComponent(file)}`, {
    headers: { ...HEADERS, Range: `bytes=${start}-${start + 30_000}` },
    signal: AbortSignal.timeout(10_000),
  });
  return res.ok ? await res.text() : undefined;
}

function readsEnglish(text: string): boolean {
  const tokens = text.toLowerCase().match(/[a-z']+/g) ?? [];
  return tokens.length >= 200 && tokens.filter((t) => COMMON.has(t)).length / tokens.length >= 0.2;
}

type ItemMetadata = Metadata & { metadata?: { title?: string | string[]; creator?: string | string[]; language?: string | string[] } };

async function inspect(doc: SearchDoc): Promise<UploadCandidate | undefined> {
  const id = doc.identifier;
  const meta = await getJson<ItemMetadata>(`https://archive.org/metadata/${encodeURIComponent(id)}`, 8_000).catch(() => undefined);
  if (!meta?.files || String(meta.metadata?.["access-restricted-item"]) === "true") return undefined;
  if ([meta.metadata?.collection ?? []].flat().some((c) => LENDING.test(c))) return undefined;
  const epubs = meta.files.filter((f) => /\.epub$/i.test(f.name) && !/_encrypted|_lcp/i.test(f.name));
  const epub = epubs.find((f) => f.source === "original") ?? epubs[0];
  if (!epub) return undefined;
  const bytes = Number(epub.size ?? 0);
  if (bytes > MAX_DOWNLOAD_BYTES) return undefined;
  const fromScans = epub.source !== "original";
  const out: UploadCandidate = {
    id,
    title: first(doc.title) ?? first(meta.metadata?.title) ?? id,
    creator: first(doc.creator) ?? first(meta.metadata?.creator),
    language: first(doc.language) ?? first(meta.metadata?.language),
    downloads: doc.downloads ?? 0,
    file: epub.name,
    bytes,
    fromScans,
    pageUrl: `https://archive.org/details/${encodeURIComponent(id)}`,
  };
  if (fromScans) {
    const text = meta.files.find((f) => /_djvu\.txt$/i.test(f.name));
    if (text) {
      out.textBytes = Number(text.size ?? 0) || undefined;
      const sample = await sampleText(id, text.name, Number(text.size ?? 0)).catch(() => undefined);
      if (sample) {
        out.english = readsEnglish(sample);
        out.preview = middlePassage(sample);
      }
    }
  }
  return out;
}

async function candidateSearch(book: Book): Promise<UploadCandidate[]> {
  const main = words(book.title.split(/[:(\[]/)[0]);
  if (!main.length) return [];
  const query = `title:(${main.join(" ")}) AND mediatype:texts AND format:EPUB AND NOT collection:(inlibrary OR printdisabled OR lendinglibrary)`;
  const params = new URLSearchParams({ q: query, rows: "40", output: "json" });
  for (const field of ["identifier", "title", "creator", "language", "downloads"]) params.append("fl[]", field);
  params.append("sort[]", "downloads desc");
  const data = await getJson<{ response?: { docs?: SearchDoc[] } }>(`https://archive.org/advancedsearch.php?${params}`);
  const authorWords = new Set(book.authors.flatMap(words));
  const docs = (data?.response?.docs ?? [])
    .map((doc) => {
      const title = first(doc.title) ?? doc.identifier;
      const item = new Set(words(title));
      const shared = main.filter((w) => item.has(w)).length / main.length;
      const named = [...authorWords].some((w) => item.has(w) || words(first(doc.creator) ?? "").includes(w));
      return { doc, rank: shared * 2 + (named ? 1 : 0) + titleScore(book, title, authorWords) + Math.log10((doc.downloads ?? 0) + 1) / 10 };
    })
    .sort((a, b) => b.rank - a.rank)
    .slice(0, INSPECT)
    .map(({ doc }) => doc);

  const found: UploadCandidate[] = [];
  // A few at a time, to be polite to Internet Archive.
  for (let i = 0; i < docs.length; i += 4) {
    const batch = await Promise.all(docs.slice(i, i + 4).map((doc) => inspect(doc).catch(() => undefined)));
    for (const item of batch) if (item) found.push(item);
  }
  return found;
}

/** The candidates already found for a book, without looking anything up. */
export function knownCandidates(bookId: string): UploadCandidate[] | undefined {
  const row = candidateTables().prepare("SELECT items FROM archive_candidates WHERE book_id = ?").get(bookId) as { items: string } | undefined;
  return row ? (JSON.parse(row.items) as UploadCandidate[]) : undefined;
}

/** Every Internet Archive member upload that could be the book. Looked up once, again after a week. */
export async function findUploadCandidates(book: Book, refresh = false): Promise<UploadCandidate[]> {
  const row = candidateTables().prepare("SELECT items, checked_at FROM archive_candidates WHERE book_id = ?").get(book.id) as
    | { items: string; checked_at: string }
    | undefined;
  if (row && !refresh && Date.now() - Date.parse(row.checked_at) < RECHECK_MS) return JSON.parse(row.items) as UploadCandidate[];
  const items = await candidateSearch(book);
  candidateTables()
    .prepare(
      `INSERT INTO archive_candidates (book_id, items, checked_at) VALUES (?, ?, ?)
       ON CONFLICT(book_id) DO UPDATE SET items = excluded.items, checked_at = excluded.checked_at`,
    )
    .run(book.id, JSON.stringify(items), new Date().toISOString());
  return items;
}

// How a copy's title is compared with the book's.
const MATCH_STOP = new Set(["the", "of", "a", "an", "and", "is", "in", "by", "to", "on", "or", "at", "for"]);
const MATCH_NOISE = new Set(["pdf", "epub", "book", "books", "ebook", "org", "zz", "bookzz", "com", "txt", "www", "libgen", "edition", "ed", "english", "full", "free", "download", "novel", "copy", "ocr", "text"]);
const MATCH_SERIES = new Set(["series", "vol", "volume", "trilogy", "part", "saga", "cycle", "collection"]);
const OTHER_WORK = new Set(
  "encyclopedia guide activity trader companion summary summaries analysis workbook magazine journal article humanities study notes sparknotes cliffsnotes review thesis quiz essay essays critique criticism lesson lessons teacher teachers scene script screenplay fanfiction fanfic savefanfiction abridged adaptation graphic audiobook excerpt sample preview".split(" "),
);
const LANGUAGES: Record<string, string> = {
  eng: "English", english: "English", en: "English", deu: "German", ger: "German", german: "German", fre: "French", fra: "French", french: "French",
  spa: "Spanish", spanish: "Spanish", ita: "Italian", italian: "Italian", por: "Portuguese", portuguese: "Portuguese", rum: "Romanian", ron: "Romanian",
  hin: "Hindi", hindi: "Hindi", rus: "Russian", russian: "Russian", dut: "Dutch", nld: "Dutch", tur: "Turkish", pol: "Polish", ara: "Arabic", chi: "Chinese", zho: "Chinese", jpn: "Japanese",
  ind: "Indonesian", ben: "Bengali", tam: "Tamil", tel: "Telugu", mar: "Marathi", urd: "Urdu", per: "Persian", fas: "Persian", gre: "Greek", ell: "Greek",
};

export function languageName(language?: string): string | undefined {
  if (!language) return undefined;
  return LANGUAGES[language.trim().toLowerCase()] ?? language;
}

function matchTokens(text: string): string[] {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[’']/g, "")
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

const kb = (bytes: number) => `${Math.max(1, Math.round(bytes / 1000))} KB`;

/**
 * How likely a copy is to be the book: title words, the author named, English, words that point
 * to another work (a guide, a journal article, fan fiction), too little text. Strong from 5,
 * possible from 3. `tried` marks a copy that already failed to narrate.
 */
export function scoreCandidate(book: Book, c: UploadCandidate, tried = false): ScoredCandidate {
  const reasons: MatchReason[] = [];
  let score = 0;
  const titleWords = matchTokens(book.title.split(/[:(\[]/)[0]).filter((w) => !MATCH_STOP.has(w));
  const own = new Set(matchTokens(`${book.title} ${book.subtitle ?? ""}`));
  const author = matchTokens(book.authors.join(" "));
  const item = matchTokens(c.title);
  const creator = matchTokens(c.creator ?? "");

  const present = titleWords.filter((w) => item.includes(w));
  if (titleWords.length && present.length === titleWords.length) {
    score += 3;
    reasons.push({ text: "Title matches", good: 1 });
  } else if (present.length) {
    score += 1;
    reasons.push({ text: "Part of the title matches", good: 0 });
  } else {
    reasons.push({ text: "Title doesn’t match", good: -1 });
  }

  const surname = matchTokens(book.authors[0] ?? "").pop();
  if (surname && (item.includes(surname) || creator.includes(surname))) {
    score += 2;
    reasons.push({ text: `Names ${book.authors[0]}`, good: 1 });
  } else if (book.authors.length) {
    reasons.push({ text: "Author not named", good: 0 });
  }

  const other = item.filter((w) => OTHER_WORK.has(w) && !own.has(w));
  if (other.length) {
    score -= 3 * Math.min(2, other.length);
    reasons.push({ text: `Looks like another work (“${other[0]}”)`, good: -1 });
  }
  const extra = item.filter(
    (w) => !own.has(w) && !author.includes(w) && !MATCH_STOP.has(w) && !MATCH_NOISE.has(w) && !MATCH_SERIES.has(w) && !OTHER_WORK.has(w) && !/^\d+$/.test(w) && w.length > 1,
  );
  if (extra.length) {
    score -= Math.min(3, extra.length);
    reasons.push({ text: `Extra words: ${[...new Set(extra)].slice(0, 3).join(", ")}`, good: -1 });
  }

  const listed = languageName(c.language);
  if (c.english === false) {
    score -= 3;
    reasons.push({ text: listed && listed !== "English" ? `Listed as ${listed} — the voices read English` : "Its text doesn’t read as English", good: -1 });
  } else if (listed === "English" || c.english) {
    score += 1;
    reasons.push({ text: "English", good: 1 });
  } else if (!listed) {
    reasons.push({ text: "Language not listed", good: 0 });
  } else {
    score -= 3;
    reasons.push({ text: `Listed as ${listed} — the voices read English`, good: -1 });
  }

  const textSize = c.fromScans ? c.textBytes : c.bytes;
  if (textSize !== undefined && textSize < (c.fromScans ? 80_000 : 40_000)) {
    score -= 4;
    reasons.push({ text: `Only ${kb(textSize)} — too short for the book`, good: -1 });
  }
  if (tried) {
    score -= 3;
    reasons.push({ text: "Tried already: narration failed", good: -1 });
  }
  const level: MatchLevel = score >= 5 ? "strong" : score >= 3 ? "possible" : "unlikely";
  return { ...c, score, level, reasons };
}

/** Best first: match, then a member's own EPUB before one made from scans, then downloads. */
export function rankCandidates(list: ScoredCandidate[]): ScoredCandidate[] {
  return [...list].sort((a, b) => b.score - a.score || Number(a.fromScans) - Number(b.fromScans) || b.downloads - a.downloads);
}

export type UploadPreview = { text?: string; where: "start" | "middle"; reason?: string };

/**
 * A short passage of a copy's real text. For a copy made from scans, from the middle of its text
 * file (a small ranged request); for a member's own EPUB up to 5 MB, the book's first paragraphs.
 * Kept once found.
 */
export async function uploadPreview(id: string): Promise<UploadPreview> {
  if (!/^[A-Za-z0-9._-]+$/.test(id)) throw new Error("Unexpected Internet Archive item.");
  const kept = candidateTables().prepare("SELECT body FROM archive_previews WHERE item_id = ?").get(id) as { body: string } | undefined;
  if (kept) return JSON.parse(kept.body) as UploadPreview;

  const meta = await getJson<Metadata>(`https://archive.org/metadata/${encodeURIComponent(id)}`, 8_000);
  if (!meta?.files || String(meta.metadata?.["access-restricted-item"]) === "true") return { where: "start", reason: "This copy is not open to read." };
  if ([meta.metadata?.collection ?? []].flat().some((c) => LENDING.test(c))) return { where: "start", reason: "This is a lending copy." };
  const epubs = meta.files.filter((f) => /\.epub$/i.test(f.name) && !/_encrypted|_lcp/i.test(f.name));
  const epub = epubs.find((f) => f.source === "original") ?? epubs[0];
  let result: UploadPreview;
  if (epub && epub.source === "original") {
    const size = Number(epub.size ?? 0);
    if (size > PREVIEW_EPUB_LIMIT) {
      result = { where: "start", reason: `No preview: this EPUB is ${(size / 1e6).toFixed(1)} MB, too large to open just to look.` };
    } else {
      const res = await fetch(`https://archive.org/download/${encodeURIComponent(id)}/${encodeURIComponent(epub.name)}`, {
        headers: HEADERS,
        signal: AbortSignal.timeout(30_000),
      });
      if (!res.ok) throw new Error(`Internet Archive answered ${res.status}.`);
      const bytes = Buffer.from(await res.arrayBuffer());
      if (bytes.length > PREVIEW_EPUB_LIMIT || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
        result = { where: "start", reason: "No preview: the file is not a readable EPUB." };
      } else {
        const text = await readEpubText(bytes);
        const passage = text.drm ? undefined : openingPassage(text);
        result = passage ? { where: "start", text: passage } : { where: "start", reason: text.drm ? "This EPUB is copy-protected (DRM)." : "No readable paragraphs were found in this EPUB." };
      }
    }
  } else {
    const text = meta.files.find((f) => /_djvu\.txt$/i.test(f.name));
    const sample = text ? await sampleText(id, text.name, Number(text.size ?? 0)) : undefined;
    const passage = sample ? middlePassage(sample) : undefined;
    result = passage ? { where: "middle", text: passage } : { where: "middle", reason: "No readable text was found in this copy." };
  }
  candidateTables()
    .prepare("INSERT INTO archive_previews (item_id, body, fetched_at) VALUES (?, ?, ?) ON CONFLICT(item_id) DO UPDATE SET body = excluded.body, fetched_at = excluded.fetched_at")
    .run(id, JSON.stringify(result), new Date().toISOString());
  return result;
}
