import Link from "next/link";
import { Cover } from "@/components/BookCard";
import { Icon } from "@/components/Icon";
import { stars } from "@/components/format";
import { loadSeries, viewSeries, type SeriesView } from "@/lib/series";
import type { Book, Rating, ShelfStatus } from "@/lib/types";

const MARKS: Record<ShelfStatus, { label: string; className: string }> = {
  read: { label: "Finished", className: "pill pill-ok" },
  reading: { label: "Reading", className: "pill pill-accent" },
  want: { label: "Want to read", className: "pill" },
  library: { label: "In your library", className: "pill" },
};

/** Which of the owner's shelves a book is on, as a small pill. */
export function ShelfMark({ status }: { status: ShelfStatus }) {
  const mark = MARKS[status];
  return (
    <span className={`${mark.className} self-start`}>
      {status === "read" ? <Icon name="check" size={13} /> : null}
      {mark.label}
    </span>
  );
}

function best(ratings: Book["ratings"]): Rating | undefined {
  return Object.values(ratings).sort((a, b) => b.count - a.count)[0];
}

async function seriesFor(book: Book): Promise<SeriesView | undefined> {
  const series = await loadSeries(book).catch(() => null);
  return series ? viewSeries(series, book) : undefined;
}

/** "Book 2 of 9 in The Expanse", under the title. Streams in once the series is known. */
export async function SeriesLine({ book }: { book: Book }) {
  const view = await seriesFor(book);
  if (!view) return null;
  const text = view.position
    ? view.order === "number"
      ? `Book ${view.position} of ${view.total} in ${view.name}`
      : `Book ${view.position} in ${view.name}`
    : `Part of ${view.name}`;
  return (
    <a href="#series" className="self-start text-[15px] font-semibold text-accent underline-offset-4 hover:underline">
      {text}
    </a>
  );
}

type Member = SeriesView["books"][number];

function SeriesCard({ member, nextLabel, numbered }: { member: Member; nextLabel?: string; numbered: boolean }) {
  const rating = best(member.ratings);
  const cover = (
    <Cover
      book={member}
      size="sm"
      className={`transition ${member.id && !member.current ? "group-hover:opacity-90" : ""} ${member.next ? "outline-2 outline-offset-[3px] outline-accent" : ""}`}
    />
  );
  return (
    <li className="flex min-w-0 flex-col gap-1" aria-current={member.current ? "page" : undefined}>
      {member.id && !member.current ? (
        <Link href={`/book/${member.id}`} className="group mb-1 block" aria-label={member.title}>
          {cover}
        </Link>
      ) : (
        <span className={`mb-1 block ${member.current ? "" : "opacity-80"}`}>{cover}</span>
      )}
      {numbered && member.position ? <span className="text-xs font-semibold tracking-[0.08em] text-muted uppercase">Book {member.position}</span> : null}
      {member.id && !member.current ? (
        <Link href={`/book/${member.id}`} className="line-clamp-2 text-sm leading-[1.3] font-semibold text-foreground hover:underline">
          {member.title}
        </Link>
      ) : (
        <span className="line-clamp-2 text-sm leading-[1.3] font-semibold text-foreground">{member.title}</span>
      )}
      <span className="flex flex-wrap items-center gap-x-2 text-[13px] text-muted tabular-nums">
        {member.year ? <span>{member.year}</span> : null}
        {rating ? (
          <span className="flex items-center gap-1 font-semibold text-foreground">
            <Icon name="star" size={13} className="text-accent" />
            {stars(rating.average)}
          </span>
        ) : null}
      </span>
      <span className="mt-1 flex flex-wrap gap-1.5">
        {member.current ? <span className="pill self-start">This book</span> : null}
        {member.status ? <ShelfMark status={member.status} /> : null}
        {member.next && nextLabel ? <span className="pill pill-accent self-start">{nextLabel}</span> : null}
      </span>
    </li>
  );
}

const GRID = "grid gap-x-4 gap-y-6 sm:gap-x-5 [grid-template-columns:repeat(auto-fill,minmax(min(100px,100%),1fr))] sm:[grid-template-columns:repeat(auto-fill,minmax(116px,1fr))]";

/** The "Series" section of a book's page: every book in the series in reading order, with the owner's shelves. */
export async function SeriesPanel({ book }: { book: Book }) {
  const view = await seriesFor(book);
  if (!view) return null;
  const numbered = view.order === "number";
  const main = numbered ? view.books.filter((b) => b.position && /^\d+(\.\d+)?$/.test(b.position)) : view.books;
  const others = view.books.filter((b) => !main.includes(b));
  const finished = view.books.filter((b) => b.status === "read").length;
  const sourceName = view.source === "wikidata" ? "Wikidata" : "Open Library";

  return (
    <section id="series" className="flex scroll-mt-4 flex-col gap-3" aria-labelledby="series-heading">
      <div className="flex flex-col gap-1">
        <h2 id="series-heading" className="title-section">Series</h2>
        <p className="hint">
          <span className="font-semibold text-foreground">{view.name}</span>
          {numbered ? `: ${view.total} ${view.total === 1 ? "book" : "books"} in reading order` : ": in order of publication, as the series is not numbered"}
          {finished ? `. You have finished ${finished}` : ""}. From{" "}
          <a href={view.url} target="_blank" rel="noreferrer" className="underline decoration-border underline-offset-4 hover:decoration-current">
            {sourceName}
          </a>
          .
        </p>
      </div>
      <ol className={GRID}>
        {main.map((member, i) => (
          <SeriesCard key={`${member.position ?? ""}-${member.title}-${i}`} member={member} nextLabel={view.nextLabel} numbered={numbered} />
        ))}
      </ol>
      {others.length ? (
        <>
          <h3 className="eyebrow pt-2">Also in the series</h3>
          <ol className={GRID}>
            {others.map((member, i) => (
              <SeriesCard key={`${member.title}-${i}`} member={member} numbered={false} />
            ))}
          </ol>
        </>
      ) : null}
    </section>
  );
}
