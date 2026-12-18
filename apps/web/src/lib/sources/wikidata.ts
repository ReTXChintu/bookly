import { plain } from "./apple-books";

/**
 * Wikidata, through its public SPARQL endpoint. No key or account is needed.
 * It says which series a book is "part of" (P179) and where in it ("series ordinal", P1545).
 */
const ENDPOINT = "https://query.wikidata.org/sparql";
const HEADERS = { "User-Agent": "Bookly/0.1 (personal book app)", Accept: "application/sparql-results+json" };

/** Kinds of item that are a book someone can read: literary work, novel, book, written work, novella, short story, collection, graphic novel, manga, comic. */
const WRITTEN = new Set(["Q7725634", "Q8261", "Q571", "Q47461344", "Q149537", "Q49084", "Q1279564", "Q725377", "Q8274", "Q1004", "Q20540385", "Q12106333"]);
/** Kinds of item that are themselves a series: novel series, book series, series of creative works, trilogy, literary cycle, sub-series. */
const SERIES = new Set(["Q1667921", "Q277759", "Q7725310", "Q13593966", "Q1371849", "Q17489659", "Q614101", "Q20937557", "Q47068459"]);

type Binding = Record<string, string>;

async function sparql(query: string, timeout = 15_000): Promise<Binding[]> {
  const response = await fetch(`${ENDPOINT}?${new URLSearchParams({ query, format: "json" })}`, {
    headers: HEADERS,
    cache: "no-store",
    signal: AbortSignal.timeout(timeout),
  });
  if (!response.ok) throw new Error(`Wikidata query failed (${response.status})`);
  const data = (await response.json()) as { results?: { bindings?: Record<string, { value: string }>[] } };
  return (data.results?.bindings ?? []).map((row) => Object.fromEntries(Object.entries(row).map(([name, cell]) => [name, cell.value])));
}

const literal = (text: string) => JSON.stringify(text);
const entity = (uri: string | undefined) => uri?.replace("http://www.wikidata.org/entity/", "") ?? "";
const list = (joined: string | undefined) => (joined ? joined.split("|").filter(Boolean) : []);

/** "Abaddon’s Gate" and "Abaddon's Gate" are the same title. */
const unquote = (text: string) => text.replace(/['’‘`]/g, "");

type TitleForms = { whole: string; main: string; rest?: string };

/** A title as a whole, the part before a colon, and the part after it ("Mistborn: The Final Empire"). */
function titleForms(title: string): TitleForms {
  const bare = unquote(title);
  const whole = plain(bare.replace(/[:()[\]]| - /g, " "));
  const cut = bare.search(/[:([]| - /);
  if (cut < 0) return { whole, main: whole };
  return { whole, main: plain(bare.slice(0, cut)), rest: plain(bare.slice(cut).replace(/^(:|\(|\[| - )/, "").trim()) || undefined };
}

/** More than one short word: "Dune" alone could be part of many titles. */
const strong = (part?: string) => Boolean(part && (part.includes(" ") || part.length >= 8));

/**
 * The same title, allowing for a series name before a colon ("Mistborn: The Final Empire" is "The Final Empire")
 * and for a subtitle after one ("Leviathan Wakes: The Expanse 1" is "Leviathan Wakes"). The part has to be more
 * than one short word, so "Chapterhouse: Dune" is not "Dune". Given the series' name, a title that is only that
 * name ("Mistborn") is not taken for every book in the series.
 */
export function sameTitle(a: string, b: string, seriesName?: string): boolean {
  const left = titleForms(a);
  const right = titleForms(b);
  if (left.whole === right.whole) return true;
  const series = seriesName ? plain(unquote(seriesName)) : undefined;
  const prefixOf = (x: TitleForms, y: TitleForms) => strong(x.rest) && x.rest === y.whole;
  const subtitleOf = (x: TitleForms, y: TitleForms) => Boolean(x.rest) && strong(x.main) && x.main === y.whole && x.main !== series;
  return prefixOf(left, right) || prefixOf(right, left) || subtitleOf(left, right) || subtitleOf(right, left);
}

const lastName = (author: string) => plain(author).split(" ").pop() ?? "";

export type WikidataMember = {
  /** Wikidata item id, Q… */
  id: string;
  title: string;
  /** Where it stands in the series as Wikidata gives it: "1", "2", "0.5". */
  ordinal?: string;
  year?: string;
  /** Open Library work ids recorded for it (some are wrong, so check the title). */
  openLibrary: string[];
  authors: string[];
};

export type WikidataSeries = {
  id: string;
  name: string;
  /** The book's own item. */
  bookItem: string;
  bookOrdinal?: string;
  members: WikidataMember[];
};

/** The book's own item: by its Open Library work id when Wikidata has it, otherwise by title and author. */
export async function findBookItem(book: { title: string; authors: string[]; openLibraryKey?: string }): Promise<string | undefined> {
  const author = book.authors[0] ? lastName(book.authors[0]) : "";
  const fits = (row: Binding) =>
    sameTitle(row.label ?? "", book.title) &&
    !list(row.types).some((type) => SERIES.has(type)) &&
    (!author || list(row.authors).length === 0 || list(row.authors).some((name) => plain(name).includes(author)));

  if (book.openLibraryKey) {
    const rows = await sparql(`
      SELECT ?item (SAMPLE(?l) AS ?label) (GROUP_CONCAT(DISTINCT ?an; separator="|") AS ?authors) (GROUP_CONCAT(DISTINCT STRAFTER(STR(?t), "entity/"); separator="|") AS ?types) WHERE {
        ?item wdt:P648 ${literal(book.openLibraryKey)} .
        FILTER NOT EXISTS { ?item wdt:P629 [] }
        OPTIONAL { ?item rdfs:label ?l FILTER(LANG(?l) IN ("en", "mul")) }
        OPTIONAL { ?item wdt:P50/rdfs:label ?an FILTER(LANG(?an) IN ("en", "mul")) }
        OPTIONAL { ?item wdt:P31 ?t }
      } GROUP BY ?item`);
    // Wikidata sometimes files a sequel's Open Library id under the first book, so the title has to agree.
    const found = rows.find(fits);
    if (found) return entity(found.item);
  }

  if (!book.authors[0]) return undefined;
  const rows = await sparql(`
    SELECT ?item ?rank (SAMPLE(?l) AS ?label) (GROUP_CONCAT(DISTINCT ?an; separator="|") AS ?authors) (GROUP_CONCAT(DISTINCT STRAFTER(STR(?t), "entity/"); separator="|") AS ?types) WHERE {
      SERVICE wikibase:mwapi {
        bd:serviceParam wikibase:endpoint "www.wikidata.org"; wikibase:api "EntitySearch"; mwapi:search ${literal(book.title)}; mwapi:language "en"; mwapi:limit "50" .
        ?item wikibase:apiOutputItem mwapi:item .
        ?rank wikibase:apiOrdinal true .
      }
      ?item wdt:P50/rdfs:label ?an . FILTER(LANG(?an) IN ("en", "mul"))
      FILTER NOT EXISTS { ?item wdt:P629 [] }
      OPTIONAL { ?item rdfs:label ?l FILTER(LANG(?l) IN ("en", "mul")) }
      OPTIONAL { ?item wdt:P31 ?t }
    } GROUP BY ?item ?rank ORDER BY ?rank`);
  const found = rows.find((row) => fits(row) && list(row.authors).length > 0);
  return found ? entity(found.item) : undefined;
}

/**
 * The series the book's item is part of, with every book in it. A book in several series
 * (Mistborn, and the wider Cosmere) is taken in the one that numbers it, the smaller one if more than one does.
 */
export async function getSeries(bookItem: string): Promise<WikidataSeries | undefined> {
  const rows = await sparql(`
    SELECT ?series ?seriesLabel ?bookOrd ?member ?memberLabel ?ord (MIN(?date) AS ?published)
           (GROUP_CONCAT(DISTINCT ?ol; separator="|") AS ?openLibrary)
           (GROUP_CONCAT(DISTINCT ?an; separator="|") AS ?authors)
           (GROUP_CONCAT(DISTINCT STRAFTER(STR(?t), "entity/"); separator="|") AS ?types) WHERE {
      wd:${bookItem} p:P179 ?bookStatement . ?bookStatement ps:P179 ?series .
      OPTIONAL { ?bookStatement pq:P1545 ?bookOrd }
      ?member p:P179 ?memberStatement . ?memberStatement ps:P179 ?series .
      OPTIONAL { ?memberStatement pq:P1545 ?ord }
      FILTER NOT EXISTS { ?member wdt:P629 [] }
      OPTIONAL { ?member wdt:P577 ?date }
      OPTIONAL { ?member wdt:P648 ?ol }
      OPTIONAL { ?member wdt:P50/rdfs:label ?an FILTER(LANG(?an) IN ("en", "mul")) }
      OPTIONAL { ?member wdt:P31 ?t }
      SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul". ?series rdfs:label ?seriesLabel . ?member rdfs:label ?memberLabel . }
    } GROUP BY ?series ?seriesLabel ?bookOrd ?member ?memberLabel ?ord`);

  const bySeries = new Map<string, WikidataSeries>();
  for (const row of rows) {
    const id = entity(row.series);
    const types = list(row.types);
    // Books only: not the film, the stage play, or a sub-series filed under the same name.
    if (!types.some((type) => WRITTEN.has(type)) || types.some((type) => SERIES.has(type))) continue;
    const label = row.memberLabel ?? "";
    if (!label || /^Q\d+$/.test(label)) continue; // no English name
    let series = bySeries.get(id);
    if (!series) {
      series = { id, name: row.seriesLabel ?? "", bookItem, bookOrdinal: row.bookOrd, members: [] };
      bySeries.set(id, series);
    }
    const memberId = entity(row.member);
    const existing = series.members.find((member) => member.id === memberId);
    if (existing) {
      existing.ordinal ??= row.ord; // a book numbered twice keeps the first number
      continue;
    }
    series.members.push({
      id: memberId,
      title: label,
      ordinal: row.ord,
      year: row.published?.slice(0, 4),
      openLibrary: list(row.openLibrary).filter((key) => /^OL\d+W$/.test(key)),
      // English and multilingual labels often repeat the same name.
      authors: [...new Set(list(row.authors))],
    });
  }

  const candidates = [...bySeries.values()].filter((series) => series.name && !/^Q\d+$/.test(series.name) && series.members.length > 1);
  candidates.sort((a, b) => Number(Boolean(b.bookOrdinal)) - Number(Boolean(a.bookOrdinal)) || a.members.length - b.members.length);
  return candidates[0];
}

/** Project Gutenberg numbers recorded for a book's Wikidata item or its editions, lowest (usually the original) first. */
export async function gutenbergIds(bookItem: string): Promise<number[]> {
  const rows = await sparql(`
    SELECT DISTINCT ?g WHERE {
      { wd:${bookItem} wdt:P2034 ?g } UNION { wd:${bookItem} wdt:P747 ?edition . ?edition wdt:P2034 ?g }
    }`);
  return rows
    .map((row) => Number(row.g))
    .filter((n) => Number.isInteger(n) && n > 0)
    .sort((a, b) => a - b);
}

/**
 * Gutenberg numbers for the Wikidata items that carry this Open Library work id, with each item's
 * English title, so the caller can check it is the same book (Wikidata's Open Library ids are
 * sometimes filed under the wrong book).
 */
export async function gutenbergByOpenLibrary(workId: string): Promise<{ title: string; ids: number[] }[]> {
  const rows = await sparql(`
    SELECT ?item (SAMPLE(?l) AS ?title) (GROUP_CONCAT(DISTINCT ?g; separator="|") AS ?ids) WHERE {
      ?item wdt:P648 ${literal(workId)} .
      { ?item wdt:P2034 ?g } UNION { ?item wdt:P747 ?edition . ?edition wdt:P2034 ?g }
      OPTIONAL { ?item rdfs:label ?l FILTER(LANG(?l) IN ("en", "mul")) }
    } GROUP BY ?item`);
  return rows.map((row) => ({
    title: row.title ?? "",
    ids: (row.ids ?? "").split("|").map(Number).filter((n) => Number.isInteger(n) && n > 0).sort((a, b) => a - b),
  }));
}
