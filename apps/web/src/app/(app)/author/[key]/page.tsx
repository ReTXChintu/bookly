import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { BookCard } from "@/components/BookCard";
import { Icon } from "@/components/Icon";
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
      <div className="flex flex-1 flex-col items-center justify-center gap-2 py-16 text-center">
        <h1 className="title-screen">Open Library did not respond</h1>
        <p className="max-w-[46ch] text-[15px] leading-normal text-muted">The author&rsquo;s page could not be loaded. Try again in a moment.</p>
      </div>
    );
  }
  if (!page) notFound();
  const view = viewAuthor(page, sort === "rating" ? "rating" : "readers");

  const facts: [string, string][] = [];
  facts.push(["Books", plural(view.works.length, "book")]);
  if (view.onShelves) facts.push(["On your shelves", plural(view.onShelves, "book")]);

  return (
    <div className="flex flex-wrap items-start gap-x-10 gap-y-8">
      {/* The photo and the plain facts */}
      <div className="flex min-w-0 gap-5 max-lg:w-full lg:flex-[0_0_248px] lg:flex-col">
        <div className="aspect-[4/5] w-[124px] shrink-0 overflow-hidden rounded-md bg-surface-2 shadow-[0_18px_40px_var(--cover-shadow)] sm:w-[160px] lg:w-[248px]">
          {view.photoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={view.photoUrl} alt={`Photo of ${view.name}`} className="h-full w-full object-cover" />
          ) : (
            <div className="grid h-full place-items-center bg-[#3d5246] font-reading text-5xl font-medium text-[#f1e6d0] lg:text-7xl" aria-hidden="true">
              {initials(view.name)}
            </div>
          )}
        </div>
        <dl className="grid content-start gap-x-4 gap-y-2 text-sm lg:grid-cols-[auto_1fr]">
          {facts.map(([name, value]) => (
            <div key={name} className="flex flex-col lg:contents">
              <dt className="text-muted">{name}</dt>
              <dd className="min-w-0 break-words">{value}</dd>
            </div>
          ))}
          <div className="flex flex-col lg:contents">
            <dt className="text-muted">More</dt>
            <dd className="flex min-w-0 flex-wrap gap-x-3">
              <a href={view.openLibraryUrl} target="_blank" rel="noreferrer" className="link">Open Library</a>
              {view.wikipediaUrl ? <a href={view.wikipediaUrl} target="_blank" rel="noreferrer" className="link">Wikipedia</a> : null}
            </dd>
          </div>
        </dl>
      </div>

      {/* Name, biography and the books */}
      <div className="flex min-w-0 flex-[999_1_520px] flex-col gap-7">
        <div className="flex flex-col gap-2">
          <Link href="/" className="flex min-h-8 items-center gap-1.5 self-start text-sm font-semibold text-muted hover:text-foreground">
            <Icon name="back" size={16} />
            Shelves
          </Link>
          <p className="eyebrow">Author</p>
          <h1 className="font-reading text-[32px] leading-[1.08] font-medium text-balance md:text-[46px]">{view.name}</h1>
          {view.years ? <p className="text-[19px] text-body">{view.years}</p> : null}
        </div>

        {view.bio ? (
          <div className="flex flex-col gap-2">
            <div className="max-w-[68ch] font-reading text-[17px] leading-[1.6] whitespace-pre-line text-body">{view.bio}</div>
            {view.bioSource ? (
              <p className="hint">
                From{" "}
                <a href={view.bioSource.url} target="_blank" rel="noreferrer" className="underline decoration-border underline-offset-4 hover:decoration-current">
                  {view.bioSource.name}
                </a>
                {view.bioSource.name === "Wikipedia" ? ", under the CC BY-SA licence." : "."}
              </p>
            ) : null}
          </div>
        ) : null}

        <section className="flex flex-col gap-4" aria-labelledby="books-heading">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-col gap-1">
              <h2 id="books-heading" className="title-section">Books</h2>
              <p className="hint">
                {view.sort === "rating"
                  ? "Highest rated on Open Library first; books with only a few ratings come last."
                  : "The ones most Open Library readers have shelved first."}{" "}
                English editions only, without summaries, study guides or boxed sets.
              </p>
            </div>
            <nav aria-label="Sort the books" className="grid grid-cols-2 gap-0.5 rounded-[14px] bg-surface-2 p-0.5">
              {SORTS.map(([value, label]) => (
                <Link
                  key={value}
                  href={value === "readers" ? `/author/${view.key}` : `/author/${view.key}?sort=${value}`}
                  aria-current={view.sort === value ? "true" : undefined}
                  scroll={false}
                  className={`flex h-11 items-center justify-center rounded-xl px-4 text-sm font-semibold whitespace-nowrap transition ${
                    view.sort === value ? "bg-accent text-accent-contrast" : "text-foreground hover:bg-surface"
                  }`}
                >
                  {label}
                </Link>
              ))}
            </nav>
          </div>

          {view.works.length === 0 ? (
            <p className="rounded-[14px] bg-surface-2 px-[18px] py-4 text-[15px] text-body">Open Library lists no books with English editions for this author.</p>
          ) : (
            <ol className="grid gap-x-4 gap-y-6 sm:gap-x-5 [grid-template-columns:repeat(auto-fill,minmax(min(100px,100%),1fr))] sm:[grid-template-columns:repeat(auto-fill,minmax(116px,1fr))]">
              {view.works.map((work) => (
                <li key={work.id} className="flex min-w-0 flex-col gap-1.5">
                  <BookCard book={work} />
                  {work.readers ? <span className="text-[13px] text-muted tabular-nums">{plural(work.readers, "reader")}</span> : null}
                  {work.status ? <ShelfMark status={work.status} /> : null}
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </div>
  );
}
