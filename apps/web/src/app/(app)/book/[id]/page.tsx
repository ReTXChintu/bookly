import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { shelfAction } from "@/app/actions";
import { AudioPanel } from "@/components/AudioPanel";
import { FreeEditionOffer } from "@/components/FreeEditionOffer";
import { Cover } from "@/components/BookCard";
import { DigestPanel } from "@/components/DigestPanel";
import { Icon } from "@/components/Icon";
import { MangaPanel } from "@/components/MangaPanel";
import { SubmitButton } from "@/components/SubmitButton";
import { OpinionsPanel } from "@/components/OpinionsPanel";
import { SeriesLine, SeriesPanel } from "@/components/SeriesPanel";
import { SimilarBooks, SimilarBooksLoading } from "@/components/SimilarBooks";
import { SHELF_NAMES, SOURCE_NAMES, ago, plural, ratingsOf, stars } from "@/components/format";
import { audioStatus } from "@/lib/audio";
import { getShelfEntry, loadBook } from "@/lib/books";
import { claudeConfigured, getDigest } from "@/lib/digest";
import { getVolume } from "@/lib/manga";
import { loadOpinions } from "@/lib/opinions";
import type { ShelfStatus } from "@/lib/types";

const STATUS_LABELS: [ShelfStatus, string][] = [
  ["want", "Want to read"],
  ["reading", "Reading"],
  ["read", "Finished"],
];

export default async function BookPage({ params, searchParams }: PageProps<"/book/[id]">) {
  const { id } = await params;
  const { audio, manga } = await searchParams;
  const book = await loadBook(decodeURIComponent(id));
  if (!book) notFound();
  const shelf = getShelfEntry(book.id);
  const status = audioStatus(book.id);
  // Ratings and reviews from the free sources; on a first visit this fetches them, which takes a second or two.
  const opinions = await loadOpinions(book).catch(() => undefined);
  // Every source that rated the book, the one with the most votes first. Without a connection, what the catalogue gave.
  const ratings = opinions?.ratings.length
    ? opinions.ratings
    : ratingsOf(book).map((rating) => ({ ...rating, name: SOURCE_NAMES[rating.source], url: undefined as string | undefined }));
  const best = ratings[0];
  const percent = shelf ? Math.round(shelf.progress * 100) : 0;
  const hasAudio = status.tracksReady > 0;
  const volume = getVolume(book.id);

  const facts: [string, string][] = [];
  if (book.published) facts.push(["Published", book.published.slice(0, 4)]);
  if (book.pageCount) facts.push(["Length", plural(book.pageCount, "page")]);
  if (book.categories.length) facts.push(["Genre", book.categories.slice(0, 3).join(", ")]);
  if (status.hasEpub) facts.push(["File", "EPUB uploaded"]);
  if (shelf?.owned) facts.push(["Play Books", "In your library"]);

  return (
    <div className="flex flex-col gap-10">
    <div className="flex flex-wrap items-start gap-x-10 gap-y-8">
      {/* The cover and the plain facts */}
      <div className="flex min-w-0 gap-5 max-lg:w-full lg:flex-[0_0_248px] lg:flex-col">
        <Cover book={book} size="lg" className="w-[124px] shrink-0 sm:w-[160px] lg:w-[248px]" />
        {facts.length ? (
          <dl className="grid content-start gap-x-4 gap-y-2 text-sm lg:grid-cols-[auto_1fr]">
            {facts.map(([name, value]) => (
              <div key={name} className="flex flex-col lg:contents">
                <dt className="text-muted">{name}</dt>
                <dd className="min-w-0 break-words">{value}</dd>
              </div>
            ))}
          </dl>
        ) : null}
      </div>

      {/* Title, description, ratings and the review digest */}
      <div className="flex min-w-0 flex-[999_1_520px] flex-col gap-7">
        <div className="flex flex-col gap-2">
          <Link href="/" className="flex min-h-8 items-center gap-1.5 self-start text-sm font-semibold text-muted hover:text-foreground">
            <Icon name="back" size={16} />
            Shelves{shelf ? ` · ${SHELF_NAMES[shelf.status]}` : ""}
          </Link>
          <h1 className="font-reading text-[32px] leading-[1.08] font-medium text-balance md:text-[46px]">{book.title}</h1>
          {book.subtitle ? <p className="font-reading text-xl leading-snug text-body">{book.subtitle}</p> : null}
          {/* "Book 2 of 9 in The Expanse": the series is looked up on the first visit, so it streams in. */}
          <Suspense fallback={null}>
            <SeriesLine book={book} />
          </Suspense>
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1.5">
            <span className="text-[19px]">
              {book.authors.length
                ? book.authors.map((author, i) => (
                    <span key={author}>
                      {i > 0 ? ", " : ""}
                      <Link
                        href={`/author/${encodeURIComponent(author)}?book=${encodeURIComponent(book.id)}`}
                        className="underline decoration-border underline-offset-4 hover:decoration-current"
                      >
                        {author}
                      </Link>
                    </span>
                  ))
                : "Unknown author"}
            </span>
            {best ? (
              <span className="flex items-baseline gap-1.5">
                <span className="font-reading text-[26px] text-accent tabular-nums">{stars(best.average)}</span>
                <span className="text-sm text-muted">
                  out of 5 on {best.name}
                  {ratings.length > 1 ? `, the most-rated of ${ratings.length} sources` : ""}
                </span>
              </span>
            ) : null}
          </div>
        </div>

        {book.description ? (
          <div className="max-w-[68ch] font-reading text-[17px] leading-[1.6] whitespace-pre-line text-body">{book.description}</div>
        ) : null}

        <Suspense fallback={null}>
          <SeriesPanel book={book} />
        </Suspense>

        <section className="flex flex-col gap-3">
          <h2 className="title-section">Ratings by source</h2>
          {ratings.length === 0 ? (
            <p className="rounded-[14px] bg-surface-2 px-[18px] py-4 text-[15px] text-body">No ratings found for this book.</p>
          ) : (
            <table className="table-card bg-surface">
              <thead>
                <tr>
                  <th scope="col" className="w-[30%]">Source</th>
                  <th scope="col" className="w-[16%] text-right!">Rating</th>
                  <th scope="col" className="max-sm:hidden">Out of 5</th>
                  <th scope="col" className="w-[26%] text-right!">Ratings counted</th>
                </tr>
              </thead>
              <tbody>
                {ratings.map((rating, i) => (
                  <tr key={rating.source}>
                    <th scope="row" className="font-semibold">
                      {rating.url ? (
                        <a href={rating.url} target="_blank" rel="noreferrer" className="underline decoration-border underline-offset-4 hover:decoration-current">
                          {rating.name}
                        </a>
                      ) : (
                        rating.name
                      )}
                    </th>
                    <td className={`text-right! font-bold tabular-nums ${i === 0 ? "text-accent" : ""}`}>{stars(rating.average)}</td>
                    <td className="max-sm:hidden">
                      <div className="bar" aria-hidden="true">
                        <div style={{ width: `${Math.min(100, (rating.average / 5) * 100)}%` }} />
                      </div>
                    </td>
                    <td className="text-right! text-muted tabular-nums">{rating.count.toLocaleString("en")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <DigestPanel bookId={book.id} digest={getDigest(book.id)} configured={claudeConfigured()} />

        {opinions ? <OpinionsPanel opinions={opinions} /> : null}
      </div>

      {/* The audiobook and this reader's own shelf */}
      <aside className="flex min-w-0 flex-[1_1_340px] flex-col gap-5">
        <AudioPanel bookId={book.id} status={status} message={typeof audio === "string" ? audio : undefined} />
        {status.state === "none" || status.state === "cancelled" ? (
          <Suspense fallback={null}>
            <FreeEditionOffer book={book} />
          </Suspense>
        ) : null}
        <MangaPanel bookId={book.id} volume={volume} message={typeof manga === "string" ? manga : undefined} />

        <section id="my-shelf" className="panel flex scroll-mt-4 flex-col gap-[18px]">
          <h2 className="title-card">My shelf</h2>

          <form action={shelfAction}>
            <input type="hidden" name="bookId" value={book.id} />
            <input type="hidden" name="intent" value="status" />
            <div className="grid grid-cols-3 gap-0.5 rounded-[14px] bg-surface-2 p-0.5">
              {STATUS_LABELS.map(([value, label]) => (
                <SubmitButton
                  key={value}
                  name="status"
                  value={value}
                  aria-pressed={shelf?.status === value}
                  className={`h-11 rounded-xl px-1 text-sm font-semibold transition disabled:opacity-60 ${
                    shelf?.status === value ? "bg-accent text-accent-contrast" : "text-foreground hover:bg-surface"
                  }`}
                >
                  {label}
                </SubmitButton>
              ))}
            </div>
          </form>

          {shelf ? (
            <>
              <form action={shelfAction} className="flex flex-col gap-2">
                <input type="hidden" name="bookId" value={book.id} />
                <input type="hidden" name="intent" value="progress" />
                <div className="flex justify-between text-sm">
                  <label htmlFor="percent" className="font-semibold">Progress</label>
                  <span className="text-muted tabular-nums">{percent}%</span>
                </div>
                <div className="bar" aria-hidden="true">
                  <div style={{ width: `${percent}%` }} />
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <input id="percent" name="percent" type="number" min={0} max={100} defaultValue={percent} className="field h-11 w-24" />
                  <span className="text-sm text-muted">%</span>
                  <SubmitButton className="btn btn-inset" pendingLabel="Saving…">Save</SubmitButton>
                </div>
                <p className="hint">
                  {hasAudio
                    ? "Follows the audiobook. You can also set the percentage by hand."
                    : volume
                      ? "Follows the pages you read. You can also set the percentage by hand."
                      : "Set how far you have read."}
                  {shelf.progressAt ? ` Updated ${ago(shelf.progressAt)}.` : ""}
                </p>
              </form>

              <form action={shelfAction} className="flex flex-wrap items-center justify-between gap-x-2">
                <input type="hidden" name="bookId" value={book.id} />
                <input type="hidden" name="intent" value="rating" />
                <span className="text-sm font-semibold">My rating</span>
                <div className="flex text-accent">
                  {[1, 2, 3, 4, 5].map((n) => {
                    const on = Boolean(shelf.myRating && n <= shelf.myRating);
                    return (
                      <button
                        key={n}
                        type="submit"
                        name="rating"
                        value={n}
                        aria-label={`Rate ${n} star${n === 1 ? "" : "s"}${shelf.myRating === n ? ", current rating" : ""}`}
                        className={`grid h-11 w-11 place-items-center rounded-[10px] transition hover:bg-surface-2 ${on ? "" : "text-muted"}`}
                      >
                        <Icon name={on ? "star" : "starOff"} size={24} />
                      </button>
                    );
                  })}
                </div>
                {shelf.myRating ? (
                  <span className="flex basis-full justify-end">
                    <button type="submit" name="rating" value="0" className="h-9 px-2 text-[13px] text-muted underline hover:text-foreground">
                      Clear rating
                    </button>
                  </span>
                ) : null}
              </form>

              <form action={shelfAction} className="flex flex-col gap-2">
                <input type="hidden" name="bookId" value={book.id} />
                <input type="hidden" name="intent" value="notes" />
                <label htmlFor="notes" className="label">Notes</label>
                <textarea id="notes" name="notes" rows={4} defaultValue={shelf.notes ?? ""} className="field resize-y font-reading text-base md:text-base" />
                <SubmitButton className="btn btn-inset self-start" pendingLabel="Saving…">Save notes</SubmitButton>
              </form>

              <form action={shelfAction} className="border-t border-border pt-1">
                <input type="hidden" name="bookId" value={book.id} />
                <input type="hidden" name="intent" value="remove" />
                <button type="submit" className="min-h-11 text-sm font-semibold text-muted hover:text-danger">Remove from my shelves</button>
              </form>
            </>
          ) : (
            <p className="hint">Put the book on a shelf to keep your progress, a rating and notes for it.</p>
          )}
        </section>
      </aside>
    </div>
      <Suspense fallback={<SimilarBooksLoading />}>
        <SimilarBooks book={book} />
      </Suspense>
    </div>
  );
}
