import { SuggestionsFeed } from "@/components/SuggestionsFeed";
import { feedbackFor, genreSuggestions, GENRES, getSuggestions, hiddenCount, isGenre } from "@/lib/suggestions";
import Link from "next/link";
import { syncPlayAction } from "@/app/actions";
import { AudioMark, BookCard, BookGrid, Cover, MangaMark, PlayBooksMark } from "@/components/BookCard";
import { Icon } from "@/components/Icon";
import { SubmitButton } from "@/components/SubmitButton";
import { SOURCE_NAMES, ago, plural, ratingsOf, stars } from "@/components/format";
import { listTracks, startPoint, type Track } from "@/lib/audio";
import { listShelf } from "@/lib/books";
import { booksWithManga, type Direction } from "@/lib/manga";
import { lastSyncs, playConnected } from "@/lib/play";
import type { ShelfBook, ShelfStatus } from "@/lib/types";

// "Reading now" has its own, larger cards above these.
const SHELVES: { status: ShelfStatus; title: string }[] = [
  { status: "want", title: "Want to read" },
  { status: "read", title: "Finished" },
  { status: "library", title: "Library" },
];

function ReadingCard({ book, tracks, manga }: { book: ShelfBook; tracks: Track[]; manga?: Direction }) {
  const rating = ratingsOf(book)[0];
  const percent = Math.round(book.shelf.progress * 100);
  const hasAudio = tracks.length > 0;
  const point = hasAudio ? startPoint(book.id) : undefined;
  const chapter = point ? tracks.find((track) => track.index === point.track)?.title : undefined;
  const href = `/book/${book.id}`;
  return (
    <div className="flex gap-4 rounded-2xl border border-border bg-surface p-[18px] sm:gap-5">
      <Link href={href} aria-label={book.title} className="w-[92px] shrink-0 self-start">
        <Cover book={book} size="sm" />
      </Link>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <Link href={href} className="font-reading text-[22px] leading-[1.2] text-foreground sm:text-2xl">{book.title}</Link>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[15px] text-muted">
          <span>{book.authors.join(", ") || "Unknown author"}</span>
          {rating ? (
            <span className="flex items-center gap-1 font-semibold text-foreground tabular-nums">
              <Icon name="star" size={14} className="text-accent" />
              {stars(rating.average)}
              <span className="font-normal text-muted">{SOURCE_NAMES[rating.source]}</span>
            </span>
          ) : null}
          {hasAudio ? <AudioMark /> : null}
          {manga ? <MangaMark comic={manga === "ltr"} /> : null}
          {book.shelf.owned ? <PlayBooksMark /> : null}
        </div>
        <div className="mt-auto flex flex-col gap-2 pt-3">
          <div className="bar" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label="Reading progress">
            <div style={{ width: `${percent}%` }} />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <span className="text-sm text-muted tabular-nums">{chapter ? `${chapter} · ${percent}%` : `${percent}% read`}</span>
            {hasAudio ? (
              <Link href={`/listen/${book.id}`} className="btn btn-primary font-semibold">Listen and read along</Link>
            ) : manga ? (
              <Link href={`/read/${book.id}`} className="btn btn-primary font-semibold">Read</Link>
            ) : (
              <Link href={`${href}#my-shelf`} className="btn">Update progress</Link>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default async function HomePage({ searchParams }: PageProps<"/">) {
  const books = listShelf();
  // Worked out once a day (or when the shelves change) and kept; only the very first visit waits for it.
  const asked = (await searchParams).genre;
  const genre = isGenre(asked) ? asked : undefined;
  const suggestions = genre ? await genreSuggestions(genre) : await getSuggestions();
  const feed = (
    <SuggestionsFeed
      suggestions={suggestions}
      genres={GENRES}
      genre={genre}
      hidden={hiddenCount()}
      feedback={feedbackFor(suggestions.groups.flatMap((group) => group.books.map((book) => book.id)))}
    />
  );
  const connected = playConnected();

  if (books.length === 0) {
    return (
      <div className="flex flex-1 flex-col gap-10">
      <div className="flex flex-col items-center justify-center gap-5 py-16 text-center">
        <div className="flex flex-col gap-2">
          <h1 className="title-screen">Your shelves are empty</h1>
          <p className="max-w-[46ch] text-[15px] leading-normal text-muted">
            Find a book to put on a shelf
            {connected ? "." : (
              <>, or <Link href="/admin" className="link">connect Google Play Books</Link> to bring in your library.</>
            )}
          </p>
        </div>
        <Link href="/search" className="btn btn-primary font-semibold">
          <Icon name="plus" size={18} />
          Find a book
        </Link>
      </div>
      {feed}
      </div>
    );
  }

  const tracks = new Map(books.map((book) => [book.id, listTracks(book.id)]));
  const hasAudio = (book: ShelfBook) => (tracks.get(book.id)?.length ?? 0) > 0;
  const manga = booksWithManga();
  const reading = books.filter((book) => book.shelf.status === "reading");
  const lastSync = connected ? lastSyncs(1)[0] : undefined;

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1.5">
          <h1 className="title-screen">Shelves</h1>
          <span className="text-[15px] text-muted">
            {plural(books.length, "book")} · {reading.length} being read · {books.filter(hasAudio).length} with an audiobook
          </span>
          {lastSync ? (
            <span className="flex items-center gap-1.5 text-[15px] text-muted">
              <span aria-hidden="true" className="grid h-5 w-5 place-items-center self-center rounded-full bg-foreground text-background">
                <Icon name="pb" size={13} />
              </span>
              Play Books · {lastSync.ok ? `last synced ${ago(lastSync.at)}` : `the last sync, ${ago(lastSync.at)}, failed`}
            </span>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2.5">
          {connected ? (
            <form action={syncPlayAction}>
              <SubmitButton className="btn" pendingLabel="Syncing…">
                <Icon name="sync" size={18} />
                Sync now
              </SubmitButton>
            </form>
          ) : null}
          <Link href="/admin#narrate" className="btn">
            <Icon name="upload" size={18} />
            Upload an EPUB
          </Link>
          <Link href="/search" className="btn btn-primary font-semibold">
            <Icon name="plus" size={18} />
            Find a book
          </Link>
        </div>
      </div>

      {reading.length ? (
        <section className="flex flex-col gap-3.5">
          <h2 className="eyebrow">Reading now</h2>
          <div className="grid gap-5 [grid-template-columns:repeat(auto-fit,minmax(min(420px,100%),1fr))]">
            {reading.map((book) => (
              <ReadingCard key={book.id} book={book} tracks={tracks.get(book.id) ?? []} manga={manga.get(book.id)} />
            ))}
          </div>
        </section>
      ) : null}

      {feed}

      {SHELVES.map(({ status, title }) => {
        const shelf = books.filter((book) => book.shelf.status === status);
        if (shelf.length === 0) return null;
        return (
          <section key={status} className="flex flex-col gap-3.5">
            <h2 className="eyebrow flex items-baseline gap-2.5">
              {title}
              <span className="font-medium tracking-normal">{shelf.length}</span>
            </h2>
            <BookGrid>
              {shelf.map((book) => (
                <BookCard key={book.id} book={book} shelf={book.shelf} hasAudio={hasAudio(book)} manga={manga.get(book.id)} />
              ))}
            </BookGrid>
          </section>
        );
      })}
    </div>
  );
}
