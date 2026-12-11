import { BookCard } from "@/components/BookCard";
import { similarBooks } from "@/lib/suggestions";
import type { Book } from "@/lib/types";

/**
 * "Similar books" under a book page: books sharing its narrowest subjects or its author that are
 * not already on the shelves. Rendered after the rest of the page (inside Suspense), because the
 * first look-up for a book takes a second or two; afterwards it is kept for a week.
 */
export async function SimilarBooks({ book }: { book: Book }) {
  const books = await similarBooks(book).catch(() => []);
  if (books.length === 0) return null;
  return (
    <section className="flex flex-col gap-3" aria-label="Similar books">
      <h2 className="title-section">Similar books</h2>
      <ul className="-mx-4 flex gap-4 overflow-x-auto px-4 pb-2 md:-mx-8 md:gap-5 md:px-8">
        {books.map((similar) => (
          <li key={similar.id} className="w-[112px] shrink-0 sm:w-[132px]">
            <BookCard book={similar} />
          </li>
        ))}
      </ul>
    </section>
  );
}

export function SimilarBooksLoading() {
  return (
    <section className="flex flex-col gap-3" aria-label="Similar books" aria-busy="true">
      <h2 className="title-section">Similar books</h2>
      <p className="hint">Finding books like this one…</p>
    </section>
  );
}
