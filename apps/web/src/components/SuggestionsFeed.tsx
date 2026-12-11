import Link from "next/link";
import { feedbackAction } from "@/app/actions";
import { BookCard } from "@/components/BookCard";
import { Icon } from "@/components/Icon";
import { SubmitButton } from "@/components/SubmitButton";
import type { FeedbackKind, GenreId, Suggestions } from "@/lib/suggestions";

type Props = {
  suggestions: Suggestions;
  genres: readonly { id: GenreId; label: string }[];
  genre?: GenreId;
  hidden: number;
  feedback: Record<string, FeedbackKind>;
};

/** The two small buttons under a suggested book: "More like this" and "Not interested". */
function Train({ bookId, current }: { bookId: string; current?: FeedbackKind }) {
  const button = "grid h-9 flex-1 place-items-center rounded-lg border border-border text-muted transition hover:bg-surface-2 hover:text-foreground disabled:opacity-60";
  return (
    <form action={feedbackAction} className="mt-1.5 flex gap-1.5">
      <input type="hidden" name="bookId" value={bookId} />
      <SubmitButton
        name="intent"
        value={current === "more" ? "clear" : "more"}
        aria-pressed={current === "more"}
        aria-label={current === "more" ? "More like this: on. Turn off" : "More like this"}
        title="More like this"
        className={`${button} ${current === "more" ? "border-accent bg-accent text-accent-contrast hover:bg-accent hover:text-accent-contrast" : ""}`}
      >
        <Icon name="plus" size={16} />
      </SubmitButton>
      <SubmitButton name="intent" value="hide" aria-label="Not interested" title="Not interested" className={button}>
        <Icon name="close" size={16} />
      </SubmitButton>
    </form>
  );
}

/**
 * The home feed: rows of books suggested from what is on the shelves, each row scrolling sideways.
 * Genre chips narrow it to one genre; the buttons under each book train it.
 */
export function SuggestionsFeed({ suggestions, genres, genre, hidden, feedback }: Props) {
  const chip = (on: boolean) =>
    `inline-flex h-9 shrink-0 items-center rounded-full border px-3.5 text-sm font-semibold transition ${
      on ? "border-accent bg-accent text-accent-contrast" : "border-border text-foreground hover:bg-surface-2"
    }`;
  return (
    <section id="suggested" className="flex scroll-mt-4 flex-col gap-5" aria-label="Suggested for you">
      <div className="flex flex-col gap-1">
        <h2 className="title-section">Suggested for you</h2>
        <p className="hint">
          Picked from what is on your shelves. Press <Icon name="plus" size={13} className="inline align-[-2px]" /> on a book for more like it, or{" "}
          <Icon name="close" size={13} className="inline align-[-2px]" /> if it is not for you.
        </p>
      </div>

      <nav aria-label="Narrow by genre" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 md:-mx-8 md:px-8">
        <Link href="/#suggested" scroll={false} className={chip(!genre)} aria-current={!genre ? "page" : undefined}>
          For you
        </Link>
        {genres.map((g) => (
          <Link key={g.id} href={`/?genre=${g.id}#suggested`} scroll={false} className={chip(genre === g.id)} aria-current={genre === g.id ? "page" : undefined}>
            {g.label}
          </Link>
        ))}
      </nav>

      {suggestions.groups.length === 0 ? (
        <p className="hint">Nothing to suggest here yet. Try another genre, or put a few books on your shelves.</p>
      ) : null}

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
                <Train bookId={book.id} current={feedback[book.id]} />
              </li>
            ))}
          </ul>
        </div>
      ))}

      {hidden > 0 ? (
        <form action={feedbackAction} className="flex flex-wrap items-center gap-2 text-sm text-muted">
          <input type="hidden" name="intent" value="clear-hidden" />
          {hidden === 1 ? "1 book is" : `${hidden} books are`} hidden from your suggestions.
          <SubmitButton className="link" pendingLabel="Restoring…">Show them again</SubmitButton>
        </form>
      ) : null}
    </section>
  );
}
