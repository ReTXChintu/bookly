import { SearchResults, type SearchResult } from "@/components/SearchResults";
import { plural, ratingsOf } from "@/components/format";
import { getShelfEntry, searchBooks } from "@/lib/books";

/** A book's description as one plain line: the catalogues send some with HTML tags in them. */
function blurb(description?: string): string | undefined {
  const plain = description?.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  return plain ? (plain.length > 240 ? `${plain.slice(0, 240).trimEnd()}…` : plain) : undefined;
}

export default async function SearchPage({ searchParams }: PageProps<"/search">) {
  const { q } = await searchParams;
  const query = typeof q === "string" ? q.trim() : "";
  if (!query) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 py-16 text-center">
        <h1 className="title-screen">Find a book</h1>
        <p className="max-w-[46ch] text-[15px] leading-normal text-muted">Type a title, an author or an ISBN in the search box above.</p>
      </div>
    );
  }

  const { books, notices } = await searchBooks(query);
  const results: SearchResult[] = books.map((book) => ({
    id: book.id,
    title: book.title,
    meta: [book.authors.join(", ") || "Unknown author", book.published?.slice(0, 4)].filter(Boolean).join(" · "),
    blurb: blurb(book.description),
    coverUrl: book.coverUrl,
    rating: ratingsOf(book)[0],
    shelf: getShelfEntry(book.id)?.status,
    free: book.ebookAccess === "public",
  }));

  const heading = (
    <div className="flex min-w-0 flex-col gap-1.5">
      <h1 className="title-screen break-words">Results for “{query}”</h1>
      <span className="text-[15px] leading-normal text-muted">
        {plural(books.length, "book")} from Google Books and Open Library. The rating shown is the one with the most ratings behind it, with its source.
      </span>
    </div>
  );
  const messages = notices.map((notice) => (
    <p key={notice} className="notice notice-danger" role="status">{notice}</p>
  ));

  return (
    <div className="flex flex-col gap-6">
      {books.length === 0 ? (
        <>
          {heading}
          {messages}
          <p className="py-16 text-center text-[15px] text-muted">No books found. Try fewer words, or the author’s name.</p>
        </>
      ) : (
        <SearchResults results={results} heading={heading}>{messages}</SearchResults>
      )}
    </div>
  );
}
