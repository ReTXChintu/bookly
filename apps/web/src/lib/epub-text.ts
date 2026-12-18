import { posix } from "node:path";
import yauzl, { type Entry, type ZipFile } from "yauzl";

/**
 * Reads the words of an EPUB held in memory, in reading order (the OPF spine), for the narration
 * studio: how many chapters and characters a text has, and a short passage to preview it. Nothing
 * is written to disk; entries larger than a book's text could be are skipped.
 */
export type EpubDoc = { href: string; paragraphs: string[]; chars: number };
export type EpubText = { docs: EpubDoc[]; chars: number; drm: boolean };

const MAX_ENTRY = 8 * 1024 * 1024;

async function readEntry(zip: ZipFile, entry: Entry): Promise<Buffer | undefined> {
  if (entry.uncompressedSize > MAX_ENTRY) return undefined;
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of (await zip.openReadStreamPromise(entry)) as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_ENTRY) return undefined;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", mdash: "—", ndash: "–", hellip: "…" };

function decode(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === "#") {
      const n = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : Number(code.slice(1));
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : " ";
    }
    return ENTITIES[code.toLowerCase()] ?? whole;
  });
}

/** The paragraphs of one XHTML page: each block element becomes one line of plain text. */
export function paragraphsOf(html: string): string[] {
  const body = html.match(/<body\b[^>]*>([\s\S]*)<\/body>/i)?.[1] ?? html;
  return decode(
    body
      .replace(/<(script|style|head)\b[\s\S]*?<\/\1>/gi, " ")
      .replace(/<\/?(p|div|h[1-6]|li|blockquote|br|tr|section|article)\b[^>]*>/gi, "\n")
      .replace(/<[^>]+>/g, ""),
  )
    .split(/\n+/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

/** The EPUB's pages in reading order with their text. */
export async function readEpubText(epub: Buffer): Promise<EpubText> {
  const zip = await yauzl.fromBufferPromise(epub, { autoClose: false, validateEntrySizes: true });
  try {
    const entries = new Map<string, Entry>();
    for await (const entry of zip.eachEntry()) {
      if (!entry.fileName.endsWith("/") && yauzl.validateFileName(entry.fileName) === null) entries.set(entry.fileName, entry);
    }
    const names = [...entries.keys()];
    const drm = names.some((name) => /(^|\/)(rights\.xml|license\.lcpl)$/i.test(name));
    const text = async (name: string) => {
      const entry = entries.get(name);
      const data = entry ? await readEntry(zip, entry) : undefined;
      return data?.toString("utf8");
    };

    // container.xml names the OPF; its spine gives the reading order.
    const container = (await text("META-INF/container.xml")) ?? "";
    const opfPath = container.match(/full-path="([^"]+)"/i)?.[1] ?? names.find((n) => /\.opf$/i.test(n));
    const opf = opfPath ? ((await text(opfPath)) ?? "") : "";
    const base = opfPath ? posix.dirname(opfPath) : "";
    const hrefs = new Map<string, string>();
    for (const item of opf.match(/<item\b[^>]*>/gi) ?? []) {
      const id = item.match(/\bid="([^"]+)"/i)?.[1];
      const href = item.match(/\bhref="([^"]+)"/i)?.[1];
      if (id && href) hrefs.set(id, posix.normalize(posix.join(base === "." ? "" : base, decodeURIComponent(href))));
    }
    let order = (opf.match(/<itemref\b[^>]*>/gi) ?? [])
      .map((ref) => hrefs.get(ref.match(/\bidref="([^"]+)"/i)?.[1] ?? ""))
      .filter((href): href is string => Boolean(href && entries.has(href)));
    if (!order.length) order = names.filter((n) => /\.x?html?$/i.test(n)).sort();

    const docs: EpubDoc[] = [];
    let chars = 0;
    for (const href of order.slice(0, 2000)) {
      const html = await text(href);
      if (!html) continue;
      const paragraphs = paragraphsOf(html);
      const size = paragraphs.reduce((sum, p) => sum + p.length, 0);
      chars += size;
      docs.push({ href, paragraphs, chars: size });
    }
    return { docs, chars, drm };
  } finally {
    await zip.close();
  }
}

/** Pages with enough words to be a chapter, rather than a title page, contents or a copyright notice. */
export function chapterCount(text: EpubText): number {
  return text.docs.filter((doc) => doc.chars >= 1500).length;
}

const FRONT_MATTER = /copyright|all rights reserved|isbn|published by|table of contents|acknowledg|dedicat|also by|printed in/i;

/** The first readable paragraphs of the book itself, about `length` characters. */
const CHAPTER_START = /^(chapter|prologue|part)\b[^.]{0,60}$|^(one|1|i)\.?$/i;

/**
 * A short passage of the book itself. Where a chapter heading ("Chapter 1", "Prologue", "One")
 * opens the story, its first paragraphs ("start"); otherwise a stretch about an eighth of the way
 * in ("early"), well past the title pages, praise and copyright notices that open most EPUBs.
 */
export function openingPassage(text: EpubText, length = 520): { text: string; where: "start" | "early" } | undefined {
  const all = text.docs.flatMap((doc) => doc.paragraphs);
  const total = all.reduce((sum, p) => sum + p.length, 0);
  const at = all.findIndex((p, i) => CHAPTER_START.test(p.trim()) && all.slice(i + 1, i + 6).join(" ").length > 400 && !FRONT_MATTER.test(all.slice(i + 1, i + 4).join(" ")));
  if (at >= 0 && at < all.length * 0.5) {
    const prose = all.slice(at + 1).filter((p) => p.length >= 40);
    let out = "";
    for (const p of prose) {
      out = out ? `${out} ${p}` : p;
      if (out.length >= length) break;
    }
    if (out.length >= 120) return { text: trimPassage(out, length), where: "start" };
  }
  if (total < 2000) return undefined;
  let skip = total / 8;
  let from = 0;
  while (from < all.length && skip > 0) skip -= all[from++].length;
  const early = middlePassage(all.slice(from, from + 80).join(" "), length);
  return early ? { text: early, where: "early" } : undefined;
}

/** Cut a passage at a sentence end near `length`, or at a word with an ellipsis. */
export function trimPassage(text: string, length = 520): string {
  if (text.length <= length + 80) return text;
  const window = text.slice(0, length + 80);
  let cut = -1;
  for (const m of window.matchAll(/[.!?][”"’)]?(?=\s)/g)) if (m.index !== undefined && m.index >= length * 0.5) cut = m.index + m[0].length;
  if (cut > 0) return window.slice(0, cut);
  return `${window.slice(0, window.lastIndexOf(" ", length))}…`;
}

/**
 * A passage from the middle of text read from page scans: the cut first sentence is dropped,
 * hyphenated line breaks are joined, and text that is mostly not words gives nothing.
 */
export function middlePassage(raw: string, length = 520): string | undefined {
  const flat = raw.replace(/(\w)-\s*\n\s*(\w)/g, "$1$2").replace(/\s+/g, " ").trim();
  const start = flat.slice(0, 1200).search(/[.!?][”"’]?\s+(?=[“"‘']?[A-Z])/);
  if (start < 0) return undefined;
  const from = flat.slice(start).replace(/^[.!?][”"’]?\s+/, "");
  const passage = trimPassage(from, length);
  const letters = (passage.match(/[A-Za-z]/g) ?? []).length;
  return passage.length >= 120 && letters / passage.length >= 0.7 ? passage : undefined;
}
