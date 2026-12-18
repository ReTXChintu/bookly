import { Suspense, type CSSProperties } from "react";
import { SearchResults, type SearchResult } from "@/components/SearchResults";
import { plural } from "@/components/format";
import { Glyph } from "@/components/reader/Glyph";
import { getShelfEntry, searchBooks } from "@/lib/books";
import { bestRating } from "@/lib/ratings";
import { plainText } from "@/lib/reader";

/** A book's description as one plain line. */
function blurb(description?: string): string | undefined {
  const plain = plainText(description);
  return plain ? (plain.length > 240 ? `${plain.slice(0, 240).trimEnd()}…` : plain) : undefined;
}

/** The results, fetched from the catalogues while the page shows a shimmering placeholder. */
async function Results({ query }: { query: string }) {
  const { books, notices } = await searchBooks(query);
  const results: SearchResult[] = books.map((book) => ({
    id: book.id,
    title: book.subtitle ? `${book.title}: ${book.subtitle}` : book.title,
    author: book.authors[0],
    meta: [book.authors.join(", ") || "Unknown author", book.published?.slice(0, 4)].filter(Boolean).join(" · "),
    blurb: blurb(book.description),
    coverUrl: book.coverUrl,
    rating: bestRating(book),
    shelf: getShelfEntry(book.id)?.status,
    free: book.ebookAccess === "public",
  }));
  return (
    <>
      <p role="status" className="rise mt-[18px] text-sm text-muted" style={{ "--i": 3 } as CSSProperties}>
        {plural(books.length, "result")} for “{query}” · the rating shown is the highest Bookly has, with its source
      </p>
      {notices.map((notice) => (
        <p key={notice} className="notice notice-danger mt-4" role="status">
          {notice}
        </p>
      ))}
      {books.length === 0 ? (
        <div className="px-4 py-16 text-center">
          <p className="font-display text-[28px] font-semibold">Nothing matches that</p>
          <p className="mt-2 text-[15px] text-muted">Try fewer words, a title or an author’s surname.</p>
        </div>
      ) : (
        <SearchResults results={results} />
      )}
    </>
  );
}

function Searching() {
  return (
    <>
      <p role="status" className="mt-[18px] text-sm text-muted">Searching Google Books and Open Library…</p>
      <div aria-hidden="true" className="mt-[18px] grid grid-cols-[repeat(auto-fill,minmax(min(100%,440px),1fr))] gap-3.5">
        {[70, 60, 80, 65, 75, 55].map((width, i) => (
          <div key={i} className="flex gap-[18px] rounded-[20px] border border-border bg-surface p-4">
            <div className="sk h-[102px] w-[68px] shrink-0 rounded-md" />
            <div className="flex-1">
              <div className="sk h-[18px] rounded-md" style={{ width: `${width}%` }} />
              <div className="sk mt-2.5 h-3 w-[40%] rounded-md" />
              <div className="sk mt-2.5 h-3 w-[55%] rounded-md" />
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

export default async function SearchPage({ searchParams }: PageProps<"/search">) {
  const { q } = await searchParams;
  const query = typeof q === "string" ? q.trim() : "";
  return (
    <div className="screen px-4 pt-10 pb-10 md:px-8">
      <p className="rise eyebrow mb-2">Open Library · Google Books · Apple Books · Internet Archive</p>
      <h1 className="rise font-display text-[clamp(40px,5vw,60px)] leading-[1.05] font-semibold tracking-[-0.02em]" style={{ "--i": 1 } as CSSProperties}>
        Search
      </h1>
      <form action="/search" role="search" className="rise relative mt-[22px]" style={{ "--i": 2 } as CSSProperties}>
        <label htmlFor="search-main" className="sr-only">Search by title, author or ISBN</label>
        <Glyph name="search" size={24} className="pointer-events-none absolute top-1/2 left-[22px] -translate-y-1/2 text-accent" />
        <input
          id="search-main"
          key={query}
          type="search"
          name="q"
          defaultValue={query}
          placeholder="Try “coelho”, “gone girl” or “frankenstein”"
          autoComplete="off"
          required
          className="h-16 w-full rounded-[14px] border border-[rgba(245,181,68,0.35)] bg-surface-2 pr-5 pl-[60px] text-lg text-foreground placeholder:text-muted md:text-xl"
        />
      </form>
      {query ? (
        <Suspense key={query} fallback={<Searching />}>
          <Results query={query} />
        </Suspense>
      ) : (
        <p className="mt-[18px] text-sm text-muted">Type a title, an author or an ISBN. Results come from both catalogues, folded together, with every rating Bookly can find.</p>
      )}
    </div>
  );
}
