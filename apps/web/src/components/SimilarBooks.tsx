import { BookCard } from "@/components/BookCard";
import { bestRating } from "@/lib/ratings";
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
  const sameAuthor = books.every((similar) => similar.authors[0] && similar.authors[0] === book.authors[0]);
  return (
    <section aria-labelledby="similar">
      <h2 id="similar" className="font-display text-[28px] font-semibold tracking-[-0.02em]">{sameAuthor ? `More by ${book.authors[0]}` : "Similar books"}</h2>
      <div className="snap-row -mx-1 flex gap-[22px] overflow-x-auto px-1 pt-[18px] pb-2.5">
        {books.map((similar, i) => (
          <div key={similar.id} className="w-[140px] shrink-0">
            <BookCard book={similar} rating={bestRating(similar, null)} index={i} />
          </div>
        ))}
      </div>
    </section>
  );
}

export function SimilarBooksLoading() {
  return (
    <section aria-label="Similar books" aria-busy="true">
      <h2 className="font-display text-[28px] font-semibold tracking-[-0.02em]">Similar books</h2>
      <div aria-hidden="true" className="flex gap-[22px] overflow-hidden pt-[18px]">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="w-[140px] shrink-0">
            <div className="sk aspect-[2/3] rounded-[10px]" />
            <div className="sk mt-3 h-3.5 w-[85%] rounded-md" />
            <div className="sk mt-2 h-3 w-[60%] rounded-md" />
          </div>
        ))}
      </div>
    </section>
  );
}
