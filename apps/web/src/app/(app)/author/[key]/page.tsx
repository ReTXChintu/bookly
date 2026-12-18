import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { BookCard } from "@/components/BookCard";
import type { CSSProperties } from "react";
import { Glyph } from "@/components/reader/Glyph";
import { bestRating } from "@/lib/ratings";
import { ShelfMark } from "@/components/SeriesPanel";
import { plural } from "@/components/format";
import { isAuthorKey, loadAuthor, resolveAuthorKey, viewAuthor, type AuthorSort } from "@/lib/authors";

const SORTS: [AuthorSort, string][] = [
  ["readers", "Most read"],
  ["rating", "Highest rated"],
];

/** Initials on a plain block, for an author with no photo. */
function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter((part) => /^\p{L}/u.test(part))
    .map((part) => part[0])
    .filter((_, i, all) => i === 0 || i === all.length - 1)
    .join("")
    .toUpperCase();
}

/**
 * An author: photo, short biography, and their books ranked by readers or by rating.
 * The address is the Open Library author key (/author/OL79034A). A link from a book may give the
 * author's name instead (/author/Frank%20Herbert?book=ol_OL893414W); that is looked up and redirected.
 */
export default async function AuthorPage({ params, searchParams }: PageProps<"/author/[key]">) {
  const { key: raw } = await params;
  const { book, sort } = await searchParams;
  const asked = decodeURIComponent(raw);
  if (!isAuthorKey(asked)) {
    const key = await resolveAuthorKey(asked, typeof book === "string" ? book : undefined);
    if (!key) notFound();
    redirect(`/author/${key}`);
  }

  let page;
  try {
    page = await loadAuthor(asked);
  } catch {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 px-4 py-16 text-center">
        <h1 className="title-screen">Open Library did not respond</h1>
        <p className="max-w-[46ch] text-[15px] leading-normal text-muted">The author&rsquo;s page could not be loaded. Try again in a moment.</p>
      </div>
    );
  }
  if (!page) notFound();
  const view = viewAuthor(page, sort === "rating" ? "rating" : "readers");

  return (
    <div className="screen px-4 pt-5 pb-12 md:px-8">
      <Link href={typeof book === "string" ? `/book/${encodeURIComponent(book)}` : "/"} className="inline-flex min-h-11 items-center gap-2 rounded-full pr-3.5 pl-2 text-sm font-bold text-body transition hover:text-foreground">
        <Glyph name="left" size={20} />
        {typeof book === "string" ? "Back to the book" : "Shelves"}
      </Link>
      <header className="flex flex-wrap items-end gap-x-10 gap-y-6 border-b border-border pt-7 pb-9">
        <div className="rise relative aspect-[4/5] w-[140px] shrink-0 overflow-hidden rounded-[14px] bg-surface-2 shadow-[0_18px_40px_-12px_rgba(0,0,0,.7)] sm:w-[180px]">
          {view.photoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={view.photoUrl} alt={`Photo of ${view.name}`} className="h-full w-full object-cover" />
          ) : (
            <div className="grid h-full place-items-center bg-surface-3 font-display text-6xl font-semibold text-accent" aria-hidden="true">
              {initials(view.name)}
            </div>
          )}
        </div>
        <div className="min-w-0 flex-[1_1_420px]">
          <p className="rise text-xs font-extrabold tracking-[0.14em] text-accent uppercase">Author</p>
          <h1 className="rise mt-2 font-display text-[clamp(48px,8vw,124px)] leading-[0.95] font-semibold tracking-[-0.03em] text-balance" style={{ "--i": 1 } as CSSProperties}>
            {view.name}
          </h1>
          <p className="rise mt-[18px] text-base text-body" style={{ "--i": 2 } as CSSProperties}>
            {[view.years, plural(view.works.length, "book"), view.onShelves ? `${plural(view.onShelves, "book")} on your shelves` : undefined].filter(Boolean).join(" · ")}
            {" · "}
            <a href={view.openLibraryUrl} target="_blank" rel="noreferrer" className="link">Open Library</a>
            {view.wikipediaUrl ? (
              <>
                {" · "}
                <a href={view.wikipediaUrl} target="_blank" rel="noreferrer" className="link">Wikipedia</a>
              </>
            ) : null}
          </p>
        </div>
      </header>

      {view.bio ? (
        <section className="mt-8 max-w-[75ch]">
          <p className="font-reading text-[18px] leading-[1.7] whitespace-pre-line text-[#e6e1d8]">{view.bio}</p>
          {view.bioSource ? (
            <p className="hint mt-2">
              From{" "}
              <a href={view.bioSource.url} target="_blank" rel="noreferrer" className="underline underline-offset-4 hover:text-foreground">
                {view.bioSource.name}
              </a>
              {view.bioSource.name === "Wikipedia" ? ", under the CC BY-SA licence." : "."}
            </p>
          ) : null}
        </section>
      ) : null}

      <section className="mt-9" aria-labelledby="books-heading">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="books-heading" className="font-display text-[30px] font-semibold tracking-[-0.02em]">Books</h2>
            <p className="hint mt-1">
              {view.sort === "rating"
                ? "Highest rated on Open Library first; books with only a few ratings come last."
                : "The ones most Open Library readers have shelved first."}{" "}
              English editions only, without summaries, study guides or boxed sets.
            </p>
          </div>
          <nav aria-label="Sort the books" className="flex gap-1 rounded-full border border-border bg-surface p-1">
            {SORTS.map(([value, label]) => (
              <Link
                key={value}
                href={value === "readers" ? `/author/${view.key}` : `/author/${view.key}?sort=${value}`}
                aria-current={view.sort === value ? "true" : undefined}
                scroll={false}
                className={`flex min-h-10 items-center rounded-full px-4 text-sm font-bold whitespace-nowrap transition hover:brightness-125 ${
                  view.sort === value ? "bg-accent text-accent-contrast" : "text-body"
                }`}
              >
                {label}
              </Link>
            ))}
          </nav>
        </div>

        {view.works.length === 0 ? (
          <p className="mt-5 rounded-[14px] bg-surface-2 px-[18px] py-4 text-[15px] text-body">Open Library lists no books with English editions for this author.</p>
        ) : (
          <ol className="mt-8 grid grid-cols-[repeat(auto-fill,minmax(min(42%,150px),1fr))] gap-x-[22px] gap-y-7 sm:grid-cols-[repeat(auto-fill,minmax(190px,1fr))]">
            {view.works.map((work, i) => (
              <li key={work.id} className="flex min-w-0 flex-col gap-1.5">
                <BookCard book={work} rating={bestRating(work, null)} index={i} />
                <span className="text-xs text-muted tabular-nums">
                  {[work.published?.slice(0, 4), work.readers ? plural(work.readers, "reader") : undefined].filter(Boolean).join(" · ")}
                </span>
                {work.status ? <ShelfMark status={work.status} /> : null}
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
