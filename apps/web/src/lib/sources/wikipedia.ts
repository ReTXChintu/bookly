import type { Book } from "../types";
import { plain } from "./apple-books";

/**
 * What critics said, from the "Reception" section of the book's English Wikipedia
 * article. No key is needed. The text is CC BY-SA, so it is shown with a link to the article.
 */
const API = "https://en.wikipedia.org/w/api.php";
const HEADERS = { "User-Agent": "Bookly/0.1 (personal book app)" };
const RECEPTION = /^(critical |literary |public |contemporary )?(reception|response|reviews?|criticism|reaction)\b|^(reception|reviews|criticism) and\b|\b(critical reception|reviews)$/i;
const MAX_CHARS = 2800;

/** Lower case without accents, for finding a name in running text. */
const fold = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export type Reception = { article: string; url: string; paragraphs: { heading?: string; text: string }[] };

async function getJson<T>(params: Record<string, string>): Promise<T | undefined> {
  const query = new URLSearchParams({ format: "json", formatversion: "2", ...params });
  const response = await fetch(`${API}?${query}`, { headers: HEADERS, signal: AbortSignal.timeout(8000) });
  return response.ok ? ((await response.json()) as T) : undefined;
}

export async function findReception(book: Book): Promise<Reception | undefined> {
  const author = book.authors[0] ?? "";
  const authorLast = plain(author).split(" ").pop() ?? "";
  const search = await getJson<{ query?: { search?: { pageid: number; title: string }[] } }>({
    action: "query",
    list: "search",
    srsearch: `${book.title} ${author} book`,
    srlimit: "5",
  });
  const title = plain(book.title);
  // The article about this book has the book's title; "Paulo Coelho" or a film of the book do not count.
  const candidates = (search?.query?.search ?? []).filter((page) => plain(page.title) === title && !/\((film|.*film|tv series|musical|play|opera|album|song)\)$/i.test(page.title));

  for (const page of candidates.slice(0, 2)) {
    const data = await getJson<{ query?: { pages?: { extract?: string }[] } }>({
      action: "query",
      prop: "extracts",
      explaintext: "1",
      exsectionformat: "wiki",
      pageids: String(page.pageid),
    });
    const extract = data?.query?.pages?.[0]?.extract;
    // The right article names the author near its top.
    if (!extract || (authorLast && !fold(extract.slice(0, 3000)).includes(authorLast))) continue;

    // Cut the article at its top-level headings ("== Plot ==") and keep the one about reception.
    const sections = extract.split(/\n==(?!=)\s*(.+?)\s*==(?!=)\n/);
    for (let i = 1; i < sections.length; i += 2) {
      if (!RECEPTION.test(sections[i].trim())) continue;
      const paragraphs: Reception["paragraphs"] = [];
      let heading: string | undefined;
      let used = 0;
      for (const line of sections[i + 1].split("\n").map((l) => l.trim()).filter(Boolean)) {
        const sub = line.match(/^=+\s*(.+?)\s*=+$/);
        if (sub) {
          heading = sub[1];
          continue;
        }
        if (used + line.length > MAX_CHARS && paragraphs.length > 0) break;
        paragraphs.push({ heading, text: line });
        heading = undefined;
        used += line.length;
      }
      if (paragraphs.length > 0) return { article: page.title, url: `https://en.wikipedia.org/?curid=${page.pageid}`, paragraphs };
    }
  }
  return undefined;
}
