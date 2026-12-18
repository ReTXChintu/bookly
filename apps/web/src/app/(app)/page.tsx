import Link from "next/link";
import type { CSSProperties } from "react";
import { syncPlayAction } from "@/app/actions";
import { AudioMark, Cover, MangaMark } from "@/components/BookCard";
import { SubmitButton } from "@/components/SubmitButton";
import { ago, plural } from "@/components/format";
import { CoverGlow } from "@/components/reader/CoverGlow";
import { ForYouFeed } from "@/components/reader/ForYouFeed";
import { Glyph } from "@/components/reader/Glyph";
import { RatingLine } from "@/components/reader/RatingLine";
import { StarField } from "@/components/reader/StarField";
import { VOICES, audioStatus, listTracks, startPoint, type Track } from "@/lib/audio";
import { listShelf } from "@/lib/books";
import { FEED_GENRES, likedGenres } from "@/lib/feed";
import { getVolume, type Direction } from "@/lib/manga";
import { lastSyncs, playConnected } from "@/lib/play";
import { bestRating } from "@/lib/ratings";
import { teaser } from "@/lib/reader";
import { hiddenCount } from "@/lib/suggestions";
import type { ShelfBook } from "@/lib/types";

type Extra = { tracks: Track[]; chapter?: string; voice?: string; manga?: { direction: Direction; page: number; pages: number } };

function extraFor(book: ShelfBook): Extra {
  const tracks = listTracks(book.id);
  const point = tracks.length ? startPoint(book.id) : undefined;
  const chapter = point ? tracks.find((track) => track.index === point.track)?.title : undefined;
  const model = tracks.length ? audioStatus(book.id).model : undefined;
  const voice = VOICES.find((v) => v.id === model)?.label.split(" ")[0];
  const volume = getVolume(book.id);
  return { tracks, chapter, voice, manga: volume ? { direction: volume.direction, page: volume.page, pages: volume.pages.length } : undefined };
}

const year = (book: ShelfBook) => book.published?.slice(0, 4);

/** The book being read, large: its cover glowing in its own colour, the progress ring, and the way back in. */
function Hero({ book, extra }: { book: ShelfBook; extra: Extra }) {
  const percent = Math.round(book.shelf.progress * 100);
  const offset = (289.03 * (1 - percent / 100)).toFixed(2);
  const listen = extra.tracks.length > 0;
  const line = teaser(book.description);
  const eyebrow = listen ? `Reading now · audiobook${extra.voice ? ` read by ${extra.voice}` : ""}` : extra.manga ? `Reading now · ${extra.manga.direction === "rtl" ? "manga" : "comic"}` : "Reading now";
  const meta = [year(book), book.pageCount ? plural(book.pageCount, "page") : undefined].filter(Boolean).join(" · ");
  return (
    <section aria-labelledby="now-title" className="relative overflow-hidden border-b border-border px-4 pt-11 pb-10 md:px-8">
      <StarField />
      <div className="relative flex flex-wrap items-center gap-12">
        <div className="rise relative w-[min(270px,62vw)] shrink-0" style={{ "--i": 0 } as CSSProperties}>
          <CoverGlow url={book.coverUrl} seed={book.title} />
          <Link href={`/book/${encodeURIComponent(book.id)}`} aria-label={`Open ${book.title}`} className="tilt floaty relative block">
            <Cover book={book} size="lg" />
          </Link>
        </div>
        <div className="min-w-0 flex-[1_1_380px]">
          <p className="rise eyebrow mb-3" style={{ "--i": 1 } as CSSProperties}>{eyebrow}</p>
          <h1 id="now-title" className="rise font-display text-[clamp(44px,6vw,80px)] leading-none font-semibold tracking-[-0.02em] text-balance" style={{ "--i": 2 } as CSSProperties}>
            {book.title}
          </h1>
          <p className="rise mt-3.5 text-base text-body" style={{ "--i": 3 } as CSSProperties}>
            {book.authors[0] ? (
              <>
                by{" "}
                <Link
                  href={`/author/${encodeURIComponent(book.authors[0])}?book=${encodeURIComponent(book.id)}`}
                  className="font-bold text-accent underline underline-offset-4 hover:text-[#ffd38a]"
                >
                  {book.authors[0]}
                </Link>
              </>
            ) : (
              "Unknown author"
            )}
            {meta ? ` · ${meta}` : ""}
          </p>
          {line ? (
            <p className="rise mt-[18px] max-w-[46ch] font-reading text-[19px] leading-[1.6] text-body italic" style={{ "--i": 4 } as CSSProperties}>
              {line}
            </p>
          ) : null}
          <div className="rise mt-[26px] flex flex-wrap items-center gap-5" style={{ "--i": 5 } as CSSProperties}>
            <div className="relative h-[88px] w-[88px]" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label="Reading progress">
              <svg width="88" height="88" viewBox="0 0 100 100" aria-hidden="true">
                <circle cx="50" cy="50" r="46" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="6" />
                <circle
                  cx="50"
                  cy="50"
                  r="46"
                  fill="none"
                  stroke="var(--accent)"
                  strokeWidth="6"
                  strokeLinecap="round"
                  strokeDasharray="289.03"
                  transform="rotate(-90 50 50)"
                  style={{ strokeDashoffset: offset, transition: "stroke-dashoffset .6s cubic-bezier(.2,.8,.2,1)", animation: "ring-fill 1.4s cubic-bezier(.2,.8,.2,1) .3s backwards" }}
                />
              </svg>
              <span className="absolute inset-0 grid place-items-center font-display text-[22px] font-semibold">{percent}%</span>
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-[15px] font-bold">{percent}% read</span>
              {extra.chapter ? <span className="text-[13px] text-muted">Last listened: {extra.chapter}</span> : null}
              {extra.manga ? <span className="text-[13px] text-muted">Page {extra.manga.page} of {extra.manga.pages}</span> : null}
              <RatingLine rating={bestRating(book)} size={13} />
            </div>
          </div>
          <div className="rise mt-7 flex flex-wrap gap-3" style={{ "--i": 6 } as CSSProperties}>
            {listen ? (
              <Link
                href={`/listen/${encodeURIComponent(book.id)}`}
                className="inline-flex min-h-[52px] items-center gap-2.5 rounded-full bg-violet px-[26px] text-base font-extrabold text-violet-contrast shadow-[0_14px_34px_-12px_rgba(169,155,255,.7)] transition hover:brightness-110 active:scale-[0.97]"
              >
                <Glyph name="play" size={20} />
                Listen
              </Link>
            ) : extra.manga ? (
              <Link
                href={`/read/${encodeURIComponent(book.id)}`}
                className="inline-flex min-h-[52px] items-center gap-2.5 rounded-full bg-accent px-[26px] text-base font-extrabold text-accent-contrast transition hover:brightness-110 active:scale-[0.97]"
              >
                <Glyph name="pages" size={20} />
                Read
              </Link>
            ) : (
              <Link
                href={`/book/${encodeURIComponent(book.id)}#my-shelf`}
                className="inline-flex min-h-[52px] items-center gap-2.5 rounded-full bg-accent px-[26px] text-base font-extrabold text-accent-contrast transition hover:brightness-110 active:scale-[0.97]"
              >
                Update progress
              </Link>
            )}
            <Link
              href={`/book/${encodeURIComponent(book.id)}`}
              className="inline-flex min-h-[52px] items-center rounded-full border border-white/14 bg-surface px-6 text-base font-bold text-foreground transition hover:border-surface-3 hover:brightness-125 active:scale-[0.97]"
            >
              Book details
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}

/** Another book being read: a smaller card with its progress and the way back in. */
function ReadingCard({ book, extra, i }: { book: ShelfBook; extra: Extra; i: number }) {
  const percent = extra.manga ? Math.round((extra.manga.page / Math.max(1, extra.manga.pages)) * 100) : Math.round(book.shelf.progress * 100);
  const href = `/book/${encodeURIComponent(book.id)}`;
  const eyebrow = extra.manga ? `${extra.manga.direction === "rtl" ? "Manga · right to left" : "Comic · left to right"}` : extra.tracks.length ? "Reading now · audiobook" : "Reading now";
  return (
    <article className="rise lift-card flex items-center gap-5 rounded-[20px] border border-border bg-surface p-5" style={{ "--i": i + 2 } as CSSProperties}>
      <Link href={href} aria-label={`Open ${book.title}`} className="tilt w-24 shrink-0">
        <Cover book={book} size="sm" />
      </Link>
      <div className="min-w-0 flex-1">
        <p className="mb-1.5 text-[11px] font-extrabold tracking-[0.14em] text-muted uppercase">{eyebrow}</p>
        <h2 className="font-display text-[26px] leading-tight font-semibold tracking-[-0.02em]">
          <Link href={href} className="hover:text-accent">{book.title}</Link>
        </h2>
        <p className="mt-1 mb-1.5 text-sm text-body">{[book.authors.join(", ") || "Unknown author", year(book)].filter(Boolean).join(" · ")}</p>
        <RatingLine rating={bestRating(book)} size={13} className="mb-3" />
        <div className="h-1.5 overflow-hidden rounded-md bg-track" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label="Reading progress">
          <div className="grow h-full rounded-md bg-accent" style={{ width: `${percent}%` }} />
        </div>
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-3">
          <span className="text-[13px] text-muted">
            {extra.manga ? `Page ${extra.manga.page} of ${extra.manga.pages}` : extra.chapter ? `${extra.chapter} · ${percent}%` : `${percent}% read`}
          </span>
          {extra.manga ? (
            <Link href={`/read/${encodeURIComponent(book.id)}`} className="inline-flex min-h-10 items-center rounded-full bg-accent px-[18px] text-sm font-extrabold text-accent-contrast transition hover:brightness-110 active:scale-[0.97]">
              Read
            </Link>
          ) : extra.tracks.length ? (
            <Link href={`/listen/${encodeURIComponent(book.id)}`} className="inline-flex min-h-10 items-center gap-2 rounded-full bg-violet-soft px-4 text-sm font-bold text-violet transition hover:brightness-125 active:scale-[0.97]">
              <Glyph name="play" size={14} />
              Listen
            </Link>
          ) : (
            <Link href={`${href}#my-shelf`} className="inline-flex min-h-10 items-center rounded-full bg-accent-soft px-4 text-sm font-bold text-accent transition hover:brightness-125 active:scale-[0.97]">
              Continue
            </Link>
          )}
        </div>
      </div>
    </article>
  );
}

/** The shelves at a glance, beside the books being read. */
function ShelfStats({ books, extras, i }: { books: ShelfBook[]; extras: Map<string, Extra>; i: number }) {
  const count = (status: ShelfBook["shelf"]["status"]) => books.filter((book) => book.shelf.status === status).length;
  const stats: [string, number, string][] = [
    ["Reading", count("reading"), "text-accent"],
    ["Want to read", count("want"), "text-foreground"],
    ["Finished", count("read"), "text-ok"],
    ["Audiobooks", books.filter((book) => extras.get(book.id)!.tracks.length).length, "text-violet"],
  ];
  return (
    <article className="rise flex flex-col justify-between gap-4 rounded-[20px] border border-border bg-surface p-5" style={{ "--i": i + 2 } as CSSProperties}>
      <div className="flex items-center justify-between gap-3">
        <p className="text-[11px] font-extrabold tracking-[0.14em] text-muted uppercase">Your shelves · {plural(books.length, "book")}</p>
        <Link href="/search" className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-accent-soft px-4 text-sm font-bold text-accent transition hover:brightness-125 active:scale-[0.97]">
          <Glyph name="search" size={14} />
          Find a book
        </Link>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
        {stats.map(([label, value, colour]) => (
          <div key={label} className="flex flex-col gap-0.5 border-b border-border pb-2 sm:border-b-0 sm:pb-0">
            <dt className="text-[13px] text-body">{label}</dt>
            <dd className={`font-display text-[34px] leading-none font-semibold ${colour}`}>{value}</dd>
          </div>
        ))}
      </dl>
    </article>
  );
}

/** One cover in a shelf row: it lifts and turns a little under the pointer. */
function ShelfTile({ book, i, extra, finished }: { book: ShelfBook; i: number; extra: Extra; finished?: boolean }) {
  const mine = book.shelf.myRating ?? 0;
  return (
    <Link href={`/book/${encodeURIComponent(book.id)}`} className="tilt rise relative w-[152px] shrink-0 text-left" style={{ "--i": Math.min(i, 10) } as CSSProperties}>
      <span className="relative block">
        <Cover book={book} className="h-[228px] w-[152px]" />
        {book.shelf.owned ? (
          <span aria-hidden="true" className="absolute top-2 right-2 grid h-7 w-7 place-items-center rounded-full bg-[rgba(11,12,22,0.85)] text-ok">
            <Glyph name="play" size={12} />
          </span>
        ) : null}
        {extra.tracks.length || extra.manga ? (
          <span className="absolute bottom-2 left-2 flex flex-col items-start gap-1">
            {extra.tracks.length ? <AudioMark onCover /> : null}
            {extra.manga ? <MangaMark onCover comic={extra.manga.direction === "ltr"} /> : null}
          </span>
        ) : null}
      </span>
      <span className="mt-3 line-clamp-2 text-sm leading-[1.3] font-bold text-foreground">{book.title}</span>
      <span className="mt-0.5 block truncate text-xs text-muted">{book.shelf.owned && !finished ? `Play Books · ${book.authors[0] ?? ""}` : (book.authors[0] ?? "Unknown author")}</span>
      {finished ? (
        <span role="img" aria-label={mine ? `You rated it ${mine} of 5` : "Not rated by you"} className="mt-1.5 flex gap-0.5 text-accent">
          {[1, 2, 3, 4, 5].map((n) => (
            <Glyph key={n} name="star" size={15} fill={n <= mine ? "var(--accent)" : "none"} />
          ))}
        </span>
      ) : null}
      <RatingLine rating={bestRating(book)} prefix={finished ? "Readers" : undefined} className="mt-1.5" />
    </Link>
  );
}

function ShelfRow({ id, title, books, extras, finished, aside, empty }: { id: string; title: string; books: ShelfBook[]; extras: Map<string, Extra>; finished?: boolean; aside?: React.ReactNode; empty: string }) {
  return (
    <section aria-labelledby={id} className="px-4 pt-8 md:px-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 id={id} className="font-display text-[30px] font-semibold tracking-[-0.02em]">{title}</h2>
          {aside}
        </div>
        <span className="text-[13px] text-muted">{plural(books.length, "book")}</span>
      </div>
      {books.length === 0 ? (
        <p className="mt-2 text-sm text-muted">{empty}</p>
      ) : (
        <div className="snap-row -mx-1 flex gap-[22px] overflow-x-auto px-1 pt-[18px] pb-[18px]">
          {books.map((book, i) => (
            <ShelfTile key={book.id} book={book} i={i} extra={extras.get(book.id)!} finished={finished} />
          ))}
        </div>
      )}
    </section>
  );
}

export default async function HomePage() {
  const books = listShelf();
  const extras = new Map(books.map((book) => [book.id, extraFor(book)]));
  const connected = playConnected();
  const lastSync = connected ? lastSyncs(1)[0] : undefined;
  const feed = <ForYouFeed genres={[...FEED_GENRES]} liked={likedGenres()} hidden={hiddenCount()} />;

  const reading = books.filter((book) => book.shelf.status === "reading");
  // The hero: the reading book listened to or moved most recently (the shelf comes newest first).
  const hero = reading.find((book) => extras.get(book.id)!.tracks.length) ?? reading[0];
  const others = reading.filter((book) => book !== hero);
  const want = books.filter((book) => book.shelf.status === "want");
  const finished = books.filter((book) => book.shelf.status === "read");
  const library = books.filter((book) => book.shelf.status === "library");

  const syncPill = connected ? (
    <>
      <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-3 py-1 text-xs font-bold text-body">
        <Glyph name="play" size={12} className="text-ok" />
        Synced from Play Books{lastSync ? ` · ${lastSync.ok ? ago(lastSync.at) : "last sync failed"}` : ""}
      </span>
      <form action={syncPlayAction}>
        <input type="hidden" name="back" value="/" />
        <SubmitButton className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border px-3 text-xs font-bold text-body transition hover:brightness-125" pendingLabel="Syncing…">
          <Glyph name="sync" size={14} />
          Sync now
        </SubmitButton>
      </form>
    </>
  ) : null;

  return (
    <div className="screen flex flex-col">
      {hero ? (
        <Hero book={hero} extra={extras.get(hero.id)!} />
      ) : (
        <section className="relative overflow-hidden border-b border-border px-4 pt-14 pb-12 md:px-8">
          <StarField />
          <div className="relative flex flex-col gap-4">
            <p className="rise eyebrow">{books.length ? `${plural(books.length, "book")} on your shelves` : "Welcome to Bookly"}</p>
            <h1 className="rise font-display text-[clamp(40px,5.5vw,72px)] leading-none font-semibold tracking-[-0.02em]" style={{ "--i": 1 } as CSSProperties}>
              {books.length ? "Nothing being read right now" : "Your shelves are empty"}
            </h1>
            <p className="rise max-w-[52ch] text-base text-body" style={{ "--i": 2 } as CSSProperties}>
              {books.length ? "Open a book and set it to Reading to see it here, with its progress." : "Find a book to put on a shelf"}
              {!books.length && !connected ? (
                <>
                  , or <Link href="/admin/settings" className="link">connect Google Play Books</Link> to bring in your library.
                </>
              ) : !books.length ? "." : ""}
            </p>
            <div className="rise" style={{ "--i": 3 } as CSSProperties}>
              <Link href="/search" className="inline-flex min-h-[52px] items-center gap-2.5 rounded-full bg-accent px-6 text-base font-extrabold text-accent-contrast transition hover:brightness-110 active:scale-[0.97]">
                <Glyph name="search" size={18} />
                Find a book
              </Link>
            </div>
          </div>
        </section>
      )}

      {books.length ? (
        <section aria-label="Also reading" className="grid gap-5 px-4 pt-9 md:px-8 [grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr))]">
          {others.map((book, i) => (
            <ReadingCard key={book.id} book={book} extra={extras.get(book.id)!} i={i} />
          ))}
          <ShelfStats books={books} extras={extras} i={others.length} />
        </section>
      ) : null}

      {books.length ? (
        <>
          <ShelfRow id="shelf-want" title="Want to read" books={want} extras={extras} empty="Nothing here yet. Mark a book as Want to read on its page." />
          <ShelfRow id="shelf-finished" title="Finished" books={finished} extras={extras} finished empty="No finished books yet." />
          {library.length || connected ? (
            <ShelfRow id="shelf-library" title="Library" books={library} extras={extras} aside={syncPill} empty="Your Play Books library is in sync; nothing else in it." />
          ) : null}
        </>
      ) : null}

      {feed}
    </div>
  );
}
