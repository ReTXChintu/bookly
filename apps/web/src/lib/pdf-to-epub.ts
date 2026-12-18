import { randomUUID } from "node:crypto";
import { writeZip } from "./zip";

/**
 * Turns a PDF the owner uploads into a plain text EPUB that the narration scripts read like any
 * other: the words of every page in reading order, with the page furniture (running headers,
 * page numbers) taken out, paragraphs rebuilt from the layout, words split across lines joined
 * again, and chapter headings found from their size or wording and written as <h2>. Text only:
 * pictures are never rendered. A locked PDF, or one that is only pictures of pages, is refused.
 */

export class PdfRefused extends Error {
  constructor(
    readonly code: "pdf-locked" | "pdf-scan" | "pdf-broken",
    message: string,
  ) {
    super(message);
  }
}

export const LOCKED_MESSAGE = "This PDF is locked (it has a password, or it forbids copying its text), so Bookly can’t read it. Upload an unlocked copy, or an EPUB.";
export const SCAN_MESSAGE = "This PDF is pictures of pages (a scan); Bookly can’t read the words in it. Upload an EPUB, or a PDF with selectable text.";
const BROKEN_MESSAGE = "This PDF could not be opened: the file looks damaged. Try another copy, or an EPUB.";

/** "%PDF-" in the first kilobyte (a few PDFs carry some bytes before it). */
export function isPdf(bytes: Buffer): boolean {
  return bytes.subarray(0, 1024).includes("%PDF-");
}

export type ConvertedPdf = { epub: Buffer; pages: number; chapters: number; chars: number };

type Item = { str: string; x: number; top: number; w: number; size: number };
type Line = { text: string; x: number; xEnd: number; top: number; size: number; page: number };
type Block = { heading: boolean; text: string };

// --- reading the PDF ---------------------------------------------------------------------------

type PdfJs = typeof import("pdfjs-dist/legacy/build/pdf.mjs");
let loading: Promise<PdfJs> | undefined;

/** pdf.js, with its worker run in this process (Node has no web workers; nothing is rendered). */
function pdfjs(): Promise<PdfJs> {
  loading ??= (async () => {
    // pdf.js wants Node 22+ (the server runs 24); this one missing piece lets it run on Node 20 too.
    const promise = Promise as unknown as { withResolvers?: unknown };
    promise.withResolvers ??= function <T>() {
      let resolve!: (value: T) => void;
      let reject!: (reason?: unknown) => void;
      const p = new Promise<T>((yes, no) => {
        resolve = yes;
        reject = no;
      });
      return { promise: p, resolve, reject };
    };
    const scope = globalThis as { pdfjsWorker?: unknown };
    scope.pdfjsWorker ??= await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
    return import("pdfjs-dist/legacy/build/pdf.mjs");
  })();
  return loading;
}

async function readLines(pdf: Buffer): Promise<{ lines: Line[]; pages: number; heights: number[] }> {
  const lib = await pdfjs();
  const task = lib.getDocument({
    data: new Uint8Array(pdf), // a copy: pdf.js takes over the buffer it is given
    disableFontFace: true,
    useSystemFonts: false,
    stopAtErrors: false,
    verbosity: 0,
  });
  let doc: Awaited<typeof task.promise>;
  try {
    doc = await task.promise;
  } catch (error) {
    const name = (error as { name?: string })?.name ?? "";
    const message = error instanceof Error ? error.message : "";
    if (name === "PasswordException" || /encrypt|password|security handler/i.test(message)) throw new PdfRefused("pdf-locked", LOCKED_MESSAGE);
    throw new PdfRefused("pdf-broken", BROKEN_MESSAGE);
  }
  try {
    // Copying the text must be allowed, or at least copying it for accessibility (reading it aloud).
    const permissions = await doc.getPermissions().catch(() => null);
    if (permissions && !permissions.has(lib.PermissionFlag.COPY) && !permissions.has(lib.PermissionFlag.COPY_FOR_ACCESSIBILITY)) {
      throw new PdfRefused("pdf-locked", LOCKED_MESSAGE);
    }
    const lines: Line[] = [];
    const heights: number[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const [, y0, , y1] = page.view;
      const height = y1 - y0;
      heights.push(height);
      const content = await page.getTextContent();
      const items: Item[] = [];
      const seen = new Set<string>();
      for (const raw of content.items) {
        if (!("str" in raw)) continue;
        const str = raw.str.replace(/[\u00a0\u2000-\u200a]/g, " ").replace(/[\u200b-\u200d\ufeff]/g, "");
        if (!str.trim()) continue;
        const [a, b, c, d, e, f] = raw.transform as number[];
        if (Math.abs(b) > Math.abs(a) * 0.1 || Math.abs(c) > Math.abs(d) * 0.1) continue; // turned text in a margin
        const size = Math.abs(d) || Math.hypot(c, d);
        if (!size) continue;
        // Some PDFs print a word twice, a hair apart, to make it look bold.
        const key = `${Math.round(e)}:${Math.round(f)}:${str}`;
        if (seen.has(key)) continue;
        seen.add(key);
        items.push({ str, x: e, top: y1 - f, w: raw.width, size });
      }
      lines.push(...toLines(items, n - 1));
      page.cleanup();
    }
    return { lines, pages: doc.numPages, heights };
  } finally {
    await task.destroy();
  }
}

/** Items on (about) the same baseline become one line, read left to right. */
function toLines(items: Item[], page: number): Line[] {
  items.sort((p, q) => p.top - q.top || p.x - q.x);
  const groups: Item[][] = [];
  for (const item of items) {
    const group = groups[groups.length - 1];
    const ref = group?.[0];
    if (ref && Math.abs(item.top - ref.top) <= 0.45 * Math.min(item.size, ref.size)) group.push(item);
    else groups.push([item]);
  }
  return groups.map((group) => {
    group.sort((p, q) => p.x - q.x);
    let text = "";
    let end = -Infinity;
    let size = 0;
    let longest = 0;
    for (const item of group) {
      if (text && item.x - end > 0.12 * item.size && !/\s$/.test(text) && !/^\s/.test(item.str)) text += " ";
      text += item.str;
      end = Math.max(end, item.x + item.w);
      if (item.str.length > longest) {
        longest = item.str.length;
        size = item.size;
      }
    }
    return { text: text.replace(/\s+/g, " ").trim(), x: group[0].x, xEnd: end, top: group[0].top, size, page };
  });
}

// --- page furniture ----------------------------------------------------------------------------------

const PAGE_NUMBER = /^(page\s+)?(\d{1,4}|[ivxlcdm]{1,7})(\s+of\s+\d{1,4})?$/i;
const CONTENTS_ENTRY = /(\.\s?){4,}\s*\d{1,4}$|…+\s*\d{1,4}$/;
const ENDS_SENTENCE = /[.!?…:]["”’)\]]*$/;
const NO_HEADING_END = /[.!?…,;:]["”’)\]]*$/;

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/** The size most of the text is set in, counted by characters. */
function bodySize(lines: Line[]): number {
  const weight = new Map<number, number>();
  for (const line of lines) {
    const size = Math.round(line.size * 4) / 4;
    weight.set(size, (weight.get(size) ?? 0) + line.text.length);
  }
  let best = 0;
  let most = -1;
  for (const [size, w] of weight) if (w > most) [best, most] = [size, w];
  return best || 10;
}

const furnitureKey = (text: string) =>
  text
    .toLowerCase()
    .replace(/\d+/g, "#")
    .replace(/\b[ivxlc]+\b/g, "#")
    .replace(/[\s|•·–—-]+/g, " ")
    .trim();

/** Running headers and footers, and page numbers, in the top or bottom 7% of a page. */
function dropFurniture(lines: Line[], heights: number[], body: number): Line[] {
  const band = (line: Line): "top" | "bottom" | null => {
    const h = heights[line.page];
    return line.top < h * 0.07 ? "top" : line.top > h * 0.93 ? "bottom" : null;
  };
  const pagesWith = new Map<string, Set<number>>();
  for (const line of lines) {
    const where = band(line);
    if (!where) continue;
    const key = `${where}:${furnitureKey(line.text)}`;
    if (!pagesWith.has(key)) pagesWith.set(key, new Set());
    pagesWith.get(key)!.add(line.page);
  }
  return lines.filter((line) => {
    const where = band(line);
    if (!where || line.size > body * 1.2) return true; // a big line at the top is a chapter heading, not a header
    const bare = line.text.replace(/^[\s\-–—|•·[(]+|[\s\-–—|•·\])]+$/g, "");
    if (PAGE_NUMBER.test(bare)) return false;
    return (pagesWith.get(`${where}:${furnitureKey(line.text)}`)?.size ?? 0) < 3;
  });
}

// --- headings, paragraphs and words split across lines ------------------------------------------------

const NUMBER_WORDS = "one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty";
const NAMED_HEADING = new RegExp(
  `^(chapter|part|book|letter)\\s+(\\d{1,3}|[ivxlc]{1,7}|(${NUMBER_WORDS})([- ](${NUMBER_WORDS}))?)\\b|^(chapter|part|book|prologue|epilogue|introduction|preface|afterword|foreword|interlude)\\b`,
  "i",
);
// The same words in body-sized type only count when capitalised ("part of the town" is not a heading).
const capitalised = (text: string) => /^[A-Z]/.test(text);

function headingText(text: string): boolean {
  const letters = text.replace(/[^A-Za-z]/g, "").length;
  return text.length <= 60 && !NO_HEADING_END.test(text) && (letters >= 2 || /^\d{1,3}$/.test(text));
}

const HYPHEN_PREFIXES = new Set(["self", "well", "ill", "half", "all", "ex", "non", "anti", "semi", "quasi", "great", "ever", "never", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety", "so", "far", "long", "short", "high", "low", "first", "second", "third"]);

/** How often each word (and each hyphenated word) appears inside lines, to judge words split at a line end. */
function wordCounts(lines: Line[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const line of lines) {
    const text = line.text.replace(/[A-Za-z]+-$/, ""); // the first half of a split word is not a word
    for (const word of text.toLowerCase().match(/[a-z]+(?:-[a-z]+)*/g) ?? []) counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  return counts;
}

/** Join two lines of one paragraph, mending a word split at the end of the first ("diffi-" "cult"). */
function joinLines(text: string, next: string, counts: Map<string, number>): string {
  if (text.endsWith("\u00ad")) return text.slice(0, -1) + next;
  const split = text.match(/([A-Za-z]+)-$/);
  const tail = next.match(/^([a-z][A-Za-z]*)/);
  if (split && tail) {
    const head = split[1].toLowerCase();
    const rest = tail[1].toLowerCase();
    const hyphened = counts.get(`${head}-${rest}`) ?? 0;
    const joined = counts.get(head + rest) ?? 0;
    // Kept when the book writes it with a hyphen elsewhere, or when it is two words the book uses
    // ("arch-enemy") and never one ("diffi-cult" is mended: "diffi" is not a word in it).
    const twoWords = head.length >= 3 && rest.length >= 3 && (counts.get(head) ?? 0) > 0 && (counts.get(rest) ?? 0) > 0;
    const keepHyphen = hyphened > joined || (!joined && (twoWords || (HYPHEN_PREFIXES.has(head) && (counts.get(rest) ?? 0) > 0)));
    return keepHyphen ? text + next : text.slice(0, -1) + next;
  }
  if (/[—/]$/.test(text)) return text + next;
  return `${text} ${next}`;
}

type Layout = { left: number; right: number };

/** Each page's left text edge (the commonest line start) and right edge, from its body-sized lines. */
function layouts(lines: Line[], body: number, pages: number): Layout[] {
  const isBody = (l: Line) => Math.abs(l.size - body) <= body * 0.15 && l.text.length > 20;
  const edges = (list: Line[]): Layout | undefined => {
    if (list.length < 4) return undefined;
    const starts = new Map<number, number>();
    for (const l of list) starts.set(Math.round(l.x), (starts.get(Math.round(l.x)) ?? 0) + 1);
    let left = 0;
    let most = -1;
    for (const [x, n] of starts) if (n > most || (n === most && x < left)) [left, most] = [x, n];
    const ends = list.map((l) => l.xEnd).sort((a, b) => a - b);
    return { left, right: ends[Math.floor(ends.length * 0.9)] };
  };
  const all = edges(lines.filter(isBody)) ?? { left: 0, right: 0 };
  const byPage: Line[][] = Array.from({ length: pages }, () => []);
  for (const l of lines) if (isBody(l)) byPage[l.page].push(l);
  return byPage.map((list) => edges(list) ?? all);
}

function toBlocks(lines: Line[], body: number, pages: number): Block[] {
  const layout = layouts(lines, body, pages);
  const gaps: number[] = [];
  for (let i = 1; i < lines.length; i++) {
    const [p, q] = [lines[i - 1], lines[i]];
    const gap = q.top - p.top;
    if (p.page === q.page && gap > 0 && gap < body * 3 && Math.abs(p.size - body) < body * 0.15 && Math.abs(q.size - body) < body * 0.15) gaps.push(gap);
  }
  const leading = median(gaps) || body * 1.3;
  const counts = wordCounts(lines);

  const big = (l: Line) => l.size >= body * 1.25;
  const indentOf = (l: Line) => l.x - layout[l.page].left;
  const width = (l: Line) => Math.max(1, layout[l.page].right - layout[l.page].left);
  const centered = (l: Line) => {
    const before = indentOf(l);
    const after = layout[l.page].right - l.xEnd;
    return before > body * 2 && after > body * 2 && Math.abs(before - after) < body * 3;
  };
  const indented = (l: Line) => indentOf(l) > body * 0.6 && indentOf(l) < width(l) * 0.3;
  // A line stopped short on purpose: the next line's first word would have fitted after it.
  // (Ragged-right text leaves gaps at the end of lines that are not paragraph ends.)
  const short = (l: Line, next: Line) => {
    const room = layout[l.page].right - l.xEnd;
    const word = next.text.split(" ")[0] ?? "";
    const perChar = (next.xEnd - next.x) / Math.max(1, next.text.length);
    return room > Math.max(body * 1.5, (word.length + 1) * perChar + body * 0.5);
  };
  const named = (l: Line) => capitalised(l.text) && NAMED_HEADING.test(l.text) && headingText(l.text);

  const blocks: Block[] = [];
  let para: Line[] = [];
  let text = "";
  let dropCap = "";
  const flush = () => {
    if (para.length) {
      // A paragraph of one capitalised line such as "Chapter 3" or "PROLOGUE" is a heading.
      const heading = para.length === 1 && (named(para[0]) || (centered(para[0]) && NAMED_HEADING.test(text) && headingText(text)));
      blocks.push({ heading, text });
    }
    para = [];
    text = "";
  };
  const addHeading = (l: Line, previous: Line | undefined) => {
    let t = /^\d{1,3}$|^[IVXLC]{1,7}$/.test(l.text) ? `Chapter ${l.text}` : l.text;
    const last = blocks[blocks.length - 1];
    // "CHAPTER 1" over "The Beginning", or a title set on two lines: one heading.
    if (last?.heading && previous && big(previous) && previous.page === l.page && l.top - previous.top < l.size * 3) {
      const joined = /^(chapter|part|book|letter)\b|^[\dIVXLC]+$/i.test(last.text) ? `${last.text}: ${t}` : `${last.text} ${t}`;
      if (joined.length <= 60) {
        last.text = joined;
        return;
      }
    }
    if (/^(chapter|part|book|letter)\s/i.test(t) && t === t.toUpperCase()) t = t.charAt(0) + t.slice(1).toLowerCase();
    blocks.push({ heading: true, text: t });
  };

  let previous: Line | undefined;
  for (const line of lines) {
    if (CONTENTS_ENTRY.test(line.text)) continue; // "Chapter 4 . . . . . 37"
    if (/^[A-Z]$/.test(line.text) && line.size >= body * 1.8) {
      dropCap = line.text; // a big first letter, set apart from the rest of its word
      continue;
    }
    if (big(line) && headingText(line.text)) {
      flush();
      addHeading(line, previous);
      previous = line;
      continue;
    }
    const lineText = dropCap ? dropCap + line.text : line.text;
    dropCap = "";
    if (para.length) {
      const prev = para[para.length - 1];
      let fresh: boolean;
      if (prev.page !== line.page) {
        // A page break: the paragraph carries on unless the next page clearly opens a new one.
        const cut = !ENDS_SENTENCE.test(text) || /[A-Za-z]-$/.test(text);
        fresh = !cut && (indented(line) || short(prev, line) || centered(line));
      } else {
        const gap = line.top - prev.top;
        fresh =
          gap > leading * 1.45 ||
          gap < 0 ||
          indented(line) ||
          centered(line) ||
          centered(prev) ||
          (short(prev, line) && (ENDS_SENTENCE.test(text) || named(prev)));
      }
      // A line that opens in lower case after an unfinished sentence carries that sentence on.
      if (fresh && /^[a-z]/.test(lineText) && !ENDS_SENTENCE.test(text) && !named(prev)) fresh = false;
      if (fresh) flush();
    }
    para.push(line);
    text = text ? joinLines(text, lineText, counts) : lineText;
    previous = line;
  }
  flush();
  return blocks;
}

/** Title pages, copyright notices and empty pages before the book's text starts. */
function dropFrontMatter(lines: Line[], body: number, pages: number): Line[] {
  const chars = new Array<number>(pages).fill(0);
  const notice = new Array<boolean>(pages).fill(false);
  const headed = new Array<boolean>(pages).fill(false);
  for (const l of lines) {
    if (CONTENTS_ENTRY.test(l.text)) continue;
    if (Math.abs(l.size - body) <= body * 0.15) chars[l.page] += l.text.length;
    if (/\bISBN\b|all rights reserved|copyright\s*©|^©/i.test(l.text)) notice[l.page] = true;
    if (capitalised(l.text) && NAMED_HEADING.test(l.text) && headingText(l.text) && !/^(contents|table of contents)$/i.test(l.text)) headed[l.page] = true;
  }
  const firstDense = chars.findIndex((c) => c >= 1000);
  if (firstDense <= 0) return lines;
  return lines.filter((l) => l.page >= firstDense || (!notice[l.page] && (headed[l.page] || chars[l.page] >= 300)));
}

// --- writing the EPUB ----------------------------------------------------------------------------

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Parts of at most ~1 MB of text, cut at headings, each well over 40,000 characters (the scripts read
 * a few big files as one stream and cut it at its headings). */
function sections(blocks: Block[]): Block[][] {
  const total = blocks.reduce((s, b) => s + b.text.length, 0);
  const count = Math.min(5, Math.ceil(total / 1_000_000));
  if (count <= 1) return [blocks];
  const target = total / count;
  const parts: Block[][] = [[]];
  let size = 0;
  for (const block of blocks) {
    const part = parts[parts.length - 1];
    if (block.heading && size >= target && parts.length < count && total - size * parts.length > 60_000) {
      parts.push([block]);
      size = block.text.length;
      continue;
    }
    part.push(block);
    size += block.text.length;
  }
  return parts;
}

function buildEpub(blocks: Block[], meta: { title: string; author: string; id: string }): Buffer {
  const lang = "en";
  const parts = sections(blocks);
  const toc: { file: string; anchor: string; title: string }[] = [];
  const files = parts.map((part, i) => {
    const file = `part-${i + 1}.xhtml`;
    const body = part
      .map((b) => {
        if (!b.heading) return `<p>${escape(b.text)}</p>`;
        const anchor = `h${toc.length + 1}`;
        toc.push({ file, anchor, title: b.text });
        return `<h2 id="${anchor}">${escape(b.text)}</h2>`;
      })
      .join("\n");
    const html = `<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="${lang}" lang="${lang}">\n<head><title>${escape(meta.title)}</title></head>\n<body>\n${body}\n</body>\n</html>\n`;
    return { file, html };
  });
  if (!toc.length) toc.push({ file: files[0].file, anchor: "", title: meta.title });

  const nav = `<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${lang}" lang="${lang}">\n<head><title>Contents</title></head>\n<body>\n<nav epub:type="toc" id="toc"><h1>Contents</h1><ol>\n${toc
    .map((t) => `<li><a href="${t.file}${t.anchor ? `#${t.anchor}` : ""}">${escape(t.title)}</a></li>`)
    .join("\n")}\n</ol></nav>\n</body>\n</html>\n`;
  const modified = new Date().toISOString().replace(/\.\d+Z$/, "Z");
  const opf = `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id" xml:lang="${lang}">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="book-id">urn:uuid:${randomUUID()}</dc:identifier>
<dc:title>${escape(meta.title)}</dc:title>
${meta.author ? `<dc:creator>${escape(meta.author)}</dc:creator>\n` : ""}<dc:language>${lang}</dc:language>
<dc:source>PDF uploaded to Bookly (book ${escape(meta.id)})</dc:source>
<meta property="dcterms:modified">${modified}</meta>
</metadata>
<manifest>
<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
${files.map((f, i) => `<item id="part${i + 1}" href="${f.file}" media-type="application/xhtml+xml"/>`).join("\n")}
</manifest>
<spine>
${files.map((_, i) => `<itemref idref="part${i + 1}"/>`).join("\n")}
</spine>
</package>
`;
  const container = `<?xml version="1.0" encoding="utf-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>
`;
  const utf8 = (s: string) => Buffer.from(s, "utf8");
  return writeZip([
    { name: "mimetype", data: Buffer.from("application/epub+zip", "ascii") },
    { name: "META-INF/container.xml", data: utf8(container) },
    { name: "OEBPS/content.opf", data: utf8(opf) },
    { name: "OEBPS/nav.xhtml", data: utf8(nav) },
    ...files.map((f) => ({ name: `OEBPS/${f.file}`, data: utf8(f.html) })),
  ]);
}

/** The PDF's words as a text EPUB titled from the book record. Throws PdfRefused for locked or scanned PDFs. */
export async function pdfToEpub(pdf: Buffer, meta: { title: string; author: string; id: string }): Promise<ConvertedPdf> {
  const { lines: raw, pages, heights } = await readLines(pdf);
  const textChars = raw.reduce((s, l) => s + l.text.replace(/\s/g, "").length, 0);
  // A scan has no words at all, or a stray line here and there (a stamp, a page number).
  if (textChars < 3000 || textChars / Math.max(1, pages) < 200) throw new PdfRefused("pdf-scan", SCAN_MESSAGE);
  const body = bodySize(raw);
  const lines = dropFrontMatter(dropFurniture(raw, heights, body), body, pages);
  const blocks = toBlocks(lines, body, pages).filter((b) => /[A-Za-z0-9]/.test(b.text));
  const chars = blocks.reduce((s, b) => s + b.text.length, 0);
  const chapters = blocks.filter((b) => b.heading && !/^(contents|table of contents)$/i.test(b.text)).length;
  return { epub: buildEpub(blocks, meta), pages, chapters, chars };
}
