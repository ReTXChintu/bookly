import { BookCard } from "@/components/BookCard";
import type { Suggestions } from "@/lib/suggestions";

/** The home feed: rows of books suggested from what is on the shelves, each row scrolling sideways. */
export function SuggestionsFeed({ suggestions }: { suggestions: Suggestions }) {
  if (suggestions.groups.length === 0) return null;
  return (
    <section className="flex flex-col gap-6" aria-label="Suggested for you">
      <div className="flex flex-col gap-1">
        <h2 className="title-section">Suggested for you</h2>
        <p className="hint">Picked from what is on your shelves. Put a book on a shelf or rate one, and this changes with it.</p>
      </div>
      {suggestions.groups.map((group) => (
        <div key={group.title} className="flex flex-col gap-3">
          <div className="flex flex-col gap-0.5">
            <h3 className="eyebrow">{group.title}</h3>
            {group.reason ? <p className="text-[13px] text-muted">{group.reason}</p> : null}
          </div>
          {/* The row runs to both edges of the page and scrolls sideways; the padding keeps the first cover in line with the text. */}
          <ul className="-mx-4 flex gap-4 overflow-x-auto px-4 pb-2 md:-mx-8 md:gap-5 md:px-8">
            {group.books.map((book) => (
              <li key={book.id} className="w-[112px] shrink-0 sm:w-[132px]">
                <BookCard book={book} />
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
