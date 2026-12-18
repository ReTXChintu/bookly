import fs from "node:fs";
import path from "node:path";
import { posix } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import yauzl, { type Entry, type ZipFile } from "yauzl";
import { getShelfEntry, setProgress, setStatus } from "./books";
import { DATA_DIR, db } from "./db";

/**
 * Manga and comics: one volume (a CBZ, or an EPUB whose pages are pictures) kept per book in
 * `<data>/manga/<bookId>.cbz|.epub`. Nothing is unpacked to disk. On upload the archive's table
 * of contents is read once and the pages are listed in reading order; a page is then read
 * straight out of the archive when it is asked for, by its place in that list. Archive entries
 * whose names reach outside the archive ("../x.png", "/etc/x", "C:\x") are never listed, so
 * they can never be served.
 */

export type Direction = "rtl" | "ltr";
export type MangaFormat = "cbz" | "epub";
/** One page: the entry it is read from (its place in the archive and its name), its picture type and size. */
export type MangaPage = { i: number; name: string; mime: string; w: number | null; h: number | null };
export type MangaVolume = {
  bookId: string;
  format: MangaFormat;
  fileName: string | null;
  bytes: number;
  pages: MangaPage[];
  direction: Direction;
  /** The page the reader is on, from 1. */
  page: number;
  /** When the reader last turned a page; null until the volume has been opened. */
  pageAt: string | null;
  /** Changes when the volume is replaced, so cached pages from the old file are not reused. */
  version: number;
};

/** The upload's outcome, as the code shown on the book's page. */
export type UploadResult = "saved" | "missing" | "too-big" | "cbr" | "cb7" | "pdf" | "not-archive" | "no-pages" | "text-epub" | "drm" | "failed";

export const MAX_UPLOAD_BYTES = 250 * 1024 * 1024;
/** A page larger than this (unpacked) is left out; no real page comes near it. */
const MAX_PAGE_BYTES = 40 * 1024 * 1024;
const MAX_PAGES = 3000;
/** XHTML and OPF files larger than this are not read when working out an EPUB's pages. */
const MAX_TEXT_BYTES = 4 * 1024 * 1024;

const IMAGE_EXTENSIONS = /\.(jpe?g|jfif|png|gif|webp|avif|bmp)$/i;
const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

// --- the table -------------------------------------------------------------------

const SCHEMA = `
CREATE TABLE IF NOT EXISTS manga_volumes (
  book_id     TEXT PRIMARY KEY REFERENCES books(id) ON DELETE CASCADE,
  format      TEXT NOT NULL,
  file_name   TEXT,
  bytes       INTEGER NOT NULL,
  pages       TEXT NOT NULL,
  direction   TEXT NOT NULL DEFAULT 'rtl',
  page        INTEGER NOT NULL DEFAULT 1,
  page_at     TEXT,
  version     INTEGER NOT NULL,
  uploaded_at TEXT NOT NULL
);
`;

// The table lives in this module rather than lib/db.ts; it is made on first use, once per connection.
const ready = new WeakSet<object>();
function conn() {
  const database = db();
  if (!ready.has(database)) {
    database.exec(SCHEMA);
    ready.add(database);
  }
  return database;
}

type Row = {
  book_id: string;
  format: MangaFormat;
  file_name: string | null;
  bytes: number;
  pages: string;
  direction: Direction;
  page: number;
  page_at: string | null;
  version: number;
};

function fromRow(row: Row): MangaVolume {
  return {
    bookId: row.book_id,
    format: row.format,
    fileName: row.file_name,
    bytes: row.bytes,
    pages: JSON.parse(row.pages) as MangaPage[],
    direction: row.direction === "ltr" ? "ltr" : "rtl",
    page: row.page,
    pageAt: row.page_at,
    version: row.version,
  };
}

export function isDirection(value: unknown): value is Direction {
  return value === "rtl" || value === "ltr";
}

/** Book ids end up in file names, so only plain ids are accepted. */
function safeId(bookId: string): string {
  if (!/^[A-Za-z0-9_-]+$/.test(bookId)) throw new Error("Unexpected book id");
  return bookId;
}

const mangaDir = () => path.join(DATA_DIR, "manga");
const volumePath = (bookId: string, format: MangaFormat) => path.join(mangaDir(), `${safeId(bookId)}.${format}`);

export function getVolume(bookId: string): MangaVolume | undefined {
  const row = conn().prepare("SELECT * FROM manga_volumes WHERE book_id = ?").get(bookId) as Row | undefined;
  return row ? fromRow(row) : undefined;
}

/** Every book that has a volume, with its reading direction, for the marks on covers. */
export function booksWithManga(): Map<string, Direction> {
  const rows = conn().prepare("SELECT book_id, direction FROM manga_volumes").all() as { book_id: string; direction: Direction }[];
  return new Map(rows.map((row) => [row.book_id, row.direction === "ltr" ? "ltr" : "rtl"]));
}

/** What the phone needs to open the reader: null when the book has no volume. */
export function mangaSummary(bookId: string): { pages: number; direction: Direction; page: number; version: number } | null {
  const volume = getVolume(bookId);
  return volume ? { pages: volume.pages.length, direction: volume.direction, page: volume.page, version: volume.version } : null;
}

/** Remembers the page the reader is on (and the reading direction), and moves the shelf's progress to match. */
export function saveMangaPage(bookId: string, page: number, direction?: Direction): MangaVolume | undefined {
  const volume = getVolume(bookId);
  if (!volume) return undefined;
  const count = volume.pages.length;
  const at = Math.min(count, Math.max(1, Math.round(page)));
  const now = new Date().toISOString();
  conn()
    .prepare("UPDATE manga_volumes SET page = ?, page_at = ?, direction = ? WHERE book_id = ?")
    .run(at, now, direction ?? volume.direction, bookId);
  const shelf = getShelfEntry(bookId);
  if (!shelf || shelf.status === "library" || shelf.status === "want") setStatus(bookId, "reading");
  setProgress(bookId, at / count, now);
  return { ...volume, page: at, pageAt: now, direction: direction ?? volume.direction };
}

export function setMangaDirection(bookId: string, direction: Direction): void {
  conn().prepare("UPDATE manga_volumes SET direction = ? WHERE book_id = ?").run(direction, bookId);
}

export function removeVolume(bookId: string): void {
  const volume = getVolume(bookId);
  conn().prepare("DELETE FROM manga_volumes WHERE book_id = ?").run(bookId);
  if (volume) fs.rmSync(volumePath(bookId, volume.format), { force: true });
}

// --- reading the archive ----------------------------------------------------------------

/** An entry's name as stored, or null when it would point outside the archive. */
function entryName(entry: Entry): string | null {
  const name = yauzl.getFileNameLowLevel(entry.generalPurposeBitFlag, entry.fileNameRaw, entry.extraFields, false);
  return yauzl.validateFileName(name) === null ? name : null;
}

type Listed = { i: number; name: string; entry: Entry };

/** Every file in the archive with a safe name, in the order the archive lists them. */
async function listEntries(zip: ZipFile): Promise<Listed[]> {
  const listed: Listed[] = [];
  let i = 0;
  for await (const entry of zip.eachEntry()) {
    const name = entryName(entry);
    if (name !== null && !name.endsWith("/")) listed.push({ i, name, entry });
    i += 1;
  }
  return listed;
}

async function open(file: string): Promise<ZipFile> {
  // Names are decoded and checked here (entryName), so a bad one skips that entry instead of failing the archive.
  return yauzl.openPromise(file, { decodeStrings: false, autoClose: false, validateEntrySizes: true });
}

/** An entry's bytes, or only the first `limit` of them. */
async function readEntry(zip: ZipFile, entry: Entry, limit = Infinity): Promise<Buffer> {
  const stream = await zip.openReadStreamPromise(entry);
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stream as AsyncIterable<Buffer>) {
    chunks.push(chunk);
    size += chunk.length;
    if (size >= limit) break; // leaving the loop destroys the stream
  }
  return Buffer.concat(chunks);
}

// --- pictures ----------------------------------------------------------------------------

/** The picture's type and size from its first bytes; null when it is not a picture a browser shows. */
export function sniffImage(bytes: Buffer): { mime: string; w: number | null; h: number | null } | null {
  if (bytes.length >= 24 && bytes.readUInt32BE(0) === 0x89504e47) {
    return { mime: "image/png", w: bytes.readUInt32BE(16), h: bytes.readUInt32BE(20) };
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    // Walk the JPEG's segments to the frame header, which holds the size.
    let at = 2;
    while (at + 9 < bytes.length) {
      if (bytes[at] !== 0xff) {
        at += 1;
        continue;
      }
      const marker = bytes[at + 1];
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0xff) {
        at += marker === 0xff ? 1 : 2;
        continue;
      }
      const length = bytes.readUInt16BE(at + 2);
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { mime: "image/jpeg", w: bytes.readUInt16BE(at + 7), h: bytes.readUInt16BE(at + 5) };
      }
      at += 2 + length;
    }
    return { mime: "image/jpeg", w: null, h: null };
  }
  if (bytes.length >= 10 && bytes.toString("latin1", 0, 3) === "GIF") {
    return { mime: "image/gif", w: bytes.readUInt16LE(6), h: bytes.readUInt16LE(8) };
  }
  if (bytes.length >= 30 && bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP") {
    const kind = bytes.toString("latin1", 12, 16);
    if (kind === "VP8 ") return { mime: "image/webp", w: bytes.readUInt16LE(26) & 0x3fff, h: bytes.readUInt16LE(28) & 0x3fff };
    if (kind === "VP8L") {
      const bits = bytes.readUInt32LE(21);
      return { mime: "image/webp", w: (bits & 0x3fff) + 1, h: ((bits >> 14) & 0x3fff) + 1 };
    }
    if (kind === "VP8X") return { mime: "image/webp", w: bytes.readUIntLE(24, 3) + 1, h: bytes.readUIntLE(27, 3) + 1 };
    return { mime: "image/webp", w: null, h: null };
  }
  if (bytes.length >= 12 && bytes.toString("latin1", 4, 12).startsWith("ftypavi")) return { mime: "image/avif", w: null, h: null };
  if (bytes.length >= 26 && bytes.toString("latin1", 0, 2) === "BM") {
    return { mime: "image/bmp", w: Math.abs(bytes.readInt32LE(18)), h: Math.abs(bytes.readInt32LE(22)) };
  }
  return null;
}

/** Hidden files, macOS resource forks and folder thumbnails are not pages. */
function isPageName(name: string): boolean {
  if (!IMAGE_EXTENSIONS.test(name)) return false;
  return !name.split("/").some((part) => part.startsWith(".") || part === "__MACOSX" || /^thumbs\.db$/i.test(part));
}

/** Reads each candidate's first bytes to confirm it is a picture and learn its size. Big JPEG headers need more. */
async function describe(zip: ZipFile, candidates: Listed[]): Promise<MangaPage[]> {
  const pages: MangaPage[] = [];
  for (const { i, name, entry } of candidates) {
    if (pages.length >= MAX_PAGES) break;
    if (entry.uncompressedSize > MAX_PAGE_BYTES || entry.isEncrypted()) continue;
    let head = await readEntry(zip, entry, 64 * 1024);
    let found = sniffImage(head);
    if (found?.mime === "image/jpeg" && found.w === null && head.length < entry.uncompressedSize) {
      head = await readEntry(zip, entry, 1024 * 1024);
      found = sniffImage(head);
    }
    if (found) pages.push({ i, name, ...found });
  }
  return pages;
}

// --- EPUB -------------------------------------------------------------------------------

function attribute(tag: string, name: string): string | undefined {
  const match = tag.match(new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i"));
  return match ? (match[2] ?? match[3]) : undefined;
}

function decodeEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16)));
}

/** A link inside the EPUB, from the file at `from`, as an entry name; null when it leaves the archive. */
function resolveHref(from: string, href: string): string | null {
  let target = decodeEntities(href).split("#")[0].split("?")[0];
  if (!target || /^[a-z][a-z0-9+.-]*:/i.test(target)) return null;
  try {
    target = decodeURIComponent(target);
  } catch {
    // a stray "%": keep the name as written
  }
  const joined = posix.normalize(posix.join(posix.dirname(from), target));
  return joined.startsWith("../") || joined.startsWith("/") || joined === ".." ? null : joined;
}

/** How much readable text an XHTML page has, without its markup, styles and scripts. */
function textLength(xhtml: string): number {
  return xhtml
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&[a-z#0-9]+;/gi, "x")
    .replace(/\s+/g, "").length;
}

/**
 * The pictures of an image-only EPUB in the order its spine reads them. "text" when most of the
 * book is text (a novel, not a comic); null when the package cannot be read, so the archive is
 * taken page by page instead.
 */
async function epubPages(zip: ZipFile, entries: Listed[]): Promise<Listed[] | "text" | "drm" | null> {
  const byName = new Map(entries.map((listed) => [listed.name, listed]));
  if (byName.has("META-INF/rights.xml")) return "drm";
  const encryption = byName.get("META-INF/encryption.xml");
  // Fonts are often "encrypted" (obfuscated) in ordinary EPUBs; only refuse when pictures or pages are.
  if (encryption && /URI="[^"]+\.(x?html?|jpe?g|png|gif|webp)"/i.test((await readEntry(zip, encryption.entry, MAX_TEXT_BYTES)).toString("utf8"))) {
    return "drm";
  }
  const container = byName.get("META-INF/container.xml");
  if (!container) return null;
  const rootfile = (await readEntry(zip, container.entry, MAX_TEXT_BYTES)).toString("utf8").match(/<rootfile\b[^>]*>/i)?.[0];
  const opfName = rootfile ? resolveHref("", attribute(rootfile, "full-path") ?? "") : null;
  const opf = opfName ? byName.get(opfName) : undefined;
  if (!opf || !opfName) return null;
  const packageXml = (await readEntry(zip, opf.entry, MAX_TEXT_BYTES)).toString("utf8");

  const manifest = new Map<string, { name: string; type: string }>();
  for (const tag of packageXml.match(/<(?:\w+:)?item\b[^>]*>/gi) ?? []) {
    const id = attribute(tag, "id");
    const href = attribute(tag, "href");
    const name = href ? resolveHref(opfName, href) : null;
    if (id && name) manifest.set(id, { name, type: (attribute(tag, "media-type") ?? "").toLowerCase() });
  }
  const spine = (packageXml.match(/<(?:\w+:)?itemref\b[^>]*>/gi) ?? [])
    .map((tag) => manifest.get(attribute(tag, "idref") ?? ""))
    .filter((item): item is { name: string; type: string } => Boolean(item));
  if (spine.length === 0) return null;

  const pages: Listed[] = [];
  let textPages = 0;
  for (const item of spine) {
    const listed = byName.get(item.name);
    if (!listed) continue;
    if (item.type.startsWith("image/")) {
      pages.push(listed);
      continue;
    }
    if (listed.entry.uncompressedSize > MAX_TEXT_BYTES) {
      textPages += 1;
      continue;
    }
    const xhtml = (await readEntry(zip, listed.entry)).toString("utf8");
    const pictures = [...xhtml.matchAll(/<(?:\w+:)?(?:img|image)\b[^>]*>/gi)]
      .map((match) => attribute(match[0], "src") ?? attribute(match[0], "xlink:href") ?? attribute(match[0], "href"))
      .map((href) => (href ? resolveHref(item.name, href) : null))
      .map((name) => (name ? byName.get(name) : undefined))
      .filter((found): found is Listed => Boolean(found) && isPageName(found!.name));
    // A page of a comic is a picture with little or no text; a chapter of a novel is mostly text.
    if (textLength(xhtml) > 600) textPages += 1;
    for (const picture of pictures) {
      if (pages.at(-1)?.name !== picture.name) pages.push(picture);
    }
  }
  if (pages.length === 0 || textPages > pages.length) return "text";
  return pages;
}

// --- upload -----------------------------------------------------------------------------

/** Looks at the first bytes of an upload: a zip, or one of the archives that cannot be read here. */
function kindOf(head: Buffer): "zip" | "cbr" | "cb7" | "pdf" | null {
  if (head.length >= 4 && head[0] === 0x50 && head[1] === 0x4b && (head[2] === 0x03 || head[2] === 0x05) && (head[3] === 0x04 || head[3] === 0x06)) return "zip";
  if (head.toString("latin1", 0, 4) === "Rar!") return "cbr";
  if (head.length >= 6 && head.readUInt32BE(0) === 0x377abcaf && head.readUInt16BE(4) === 0x271c) return "cb7";
  if (head.toString("latin1", 0, 5) === "%PDF-") return "pdf";
  return null;
}

/** Works out a volume's pages, in reading order. */
async function analyse(file: string, uploadName: string): Promise<{ format: MangaFormat; pages: MangaPage[] } | UploadResult> {
  const zip = await open(file);
  try {
    const entries = await listEntries(zip);
    const isEpub = entries.some((e) => e.name === "META-INF/container.xml") || /\.epub$/i.test(uploadName);
    let candidates: Listed[] | null = null;
    if (isEpub) {
      const found = await epubPages(zip, entries);
      if (found === "text") return "text-epub";
      if (found === "drm") return "drm";
      candidates = found;
    }
    // A CBZ, or an EPUB whose package could not be read: every picture, in natural order (page2 before page10).
    candidates ??= entries.filter((e) => isPageName(e.name)).sort((a, b) => collator.compare(a.name, b.name));
    const pages = await describe(zip, candidates);
    if (pages.length === 0) return isEpub ? "text-epub" : "no-pages";
    return { format: isEpub ? "epub" : "cbz", pages };
  } finally {
    zip.close();
  }
}

/** Saves an uploaded volume for a book, replacing any earlier one. */
export async function saveVolume(bookId: string, upload: File, direction: Direction): Promise<UploadResult> {
  if (upload.size > MAX_UPLOAD_BYTES) return "too-big";
  fs.mkdirSync(mangaDir(), { recursive: true });
  const temp = path.join(mangaDir(), `${safeId(bookId)}.${process.pid}.${Date.now()}.upload`);
  try {
    await pipeline(Readable.fromWeb(upload.stream() as import("node:stream/web").ReadableStream), fs.createWriteStream(temp));
    const head = Buffer.alloc(8);
    const fd = fs.openSync(temp, "r");
    try {
      fs.readSync(fd, head, 0, head.length, 0);
    } finally {
      fs.closeSync(fd);
    }
    const kind = kindOf(head);
    if (kind !== "zip") return kind ?? "not-archive";

    let found: Awaited<ReturnType<typeof analyse>>;
    try {
      found = await analyse(temp, upload.name);
    } catch {
      return "not-archive";
    }
    if (typeof found === "string") return found;

    const previous = getVolume(bookId);
    if (previous) fs.rmSync(volumePath(bookId, previous.format), { force: true });
    fs.renameSync(temp, volumePath(bookId, found.format));
    const now = new Date().toISOString();
    conn()
      .prepare(
        `INSERT INTO manga_volumes (book_id, format, file_name, bytes, pages, direction, page, page_at, version, uploaded_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, NULL, ?, ?)
         ON CONFLICT(book_id) DO UPDATE SET format = excluded.format, file_name = excluded.file_name, bytes = excluded.bytes,
           pages = excluded.pages, direction = excluded.direction, page = 1, page_at = NULL, version = excluded.version,
           uploaded_at = excluded.uploaded_at`,
      )
      .run(bookId, found.format, upload.name.slice(0, 200) || null, upload.size, JSON.stringify(found.pages), direction, Date.now(), now);
    if (!getShelfEntry(bookId)) setStatus(bookId, "library");
    return "saved";
  } catch {
    return "failed";
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

// --- serving ----------------------------------------------------------------------------

/**
 * Page `number` (from 1) of the book's volume, read out of the archive. Only pages listed at
 * upload can be asked for, so nothing else in the archive (or outside it) can be reached.
 */
export async function readPage(bookId: string, number: number): Promise<{ bytes: Buffer; mime: string; version: number } | undefined> {
  const volume = getVolume(bookId);
  const page = Number.isInteger(number) ? volume?.pages[number - 1] : undefined;
  if (!volume || !page) return undefined;
  const file = volumePath(bookId, volume.format);
  if (!fs.existsSync(file)) return undefined;
  const zip = await open(file);
  try {
    let i = 0;
    for await (const entry of zip.eachEntry()) {
      if (i++ !== page.i) continue;
      // The entry must still be the one listed at upload, with a safe name and a sane size.
      if (entryName(entry) !== page.name || entry.uncompressedSize > MAX_PAGE_BYTES) return undefined;
      const bytes = await readEntry(zip, entry);
      return { bytes, mime: page.mime, version: volume.version };
    }
    return undefined;
  } finally {
    zip.close();
  }
}
