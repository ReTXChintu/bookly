"use client";

import Link from "next/link";
import { useState } from "react";
import { shelfAction } from "@/app/actions";
import { Cover } from "@/components/BookCard";
import { Icon } from "@/components/Icon";
import { SubmitButton } from "@/components/SubmitButton";
import { SHELF_NAMES, SOURCE_NAMES, plural, stars, type SourcedRating } from "@/components/format";
import type { ShelfStatus } from "@/lib/types";

export type SearchResult = {
  id: string;
  title: string;
  meta: string;
  blurb?: string;
  coverUrl?: string;
  rating?: SourcedRating;
  shelf?: ShelfStatus;
  /** Public domain: a free edition can be narrated (Project Gutenberg or Internet Archive). */
  free?: boolean;
};

const SHELF_LINES: Record<ShelfStatus, string> = {
  want: `On your ${SHELF_NAMES.want} shelf`,
  reading: "You are reading this",
  read: `On your ${SHELF_NAMES.read} shelf`,
  library: "In your library",
};

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`h-11 rounded-full border px-4 text-sm font-semibold transition ${
        on ? "border-foreground bg-foreground text-background" : "border-border bg-surface-2 text-foreground hover:border-control"
      }`}
    >
      {children}
    </button>
  );
}

/** The results of a search, with the two ways of narrowing and ordering them. */
export function SearchResults({ results, heading, children }: { results: SearchResult[]; heading: React.ReactNode; children?: React.ReactNode }) {
  const [onlyMine, setOnlyMine] = useState(false);
  const [byRating, setByRating] = useState(false);
  // Books put on the "Want to read" shelf from this page, so the card changes at once.
  const [added, setAdded] = useState<string[]>([]);

  const shelfOf = (book: SearchResult): ShelfStatus | undefined => book.shelf ?? (added.includes(book.id) ? "want" : undefined);
  const mine = results.filter(shelfOf);
  let shown = onlyMine ? mine : results;
  if (byRating) shown = [...shown].sort((a, b) => (b.rating?.average ?? 0) - (a.rating?.average ?? 0));

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        {heading}
        <div className="flex flex-wrap gap-2">
          <Chip on={!onlyMine} onClick={() => setOnlyMine(false)}>All {results.length}</Chip>
          <Chip on={onlyMine} onClick={() => setOnlyMine(true)}>On my shelves {mine.length}</Chip>
          <Chip on={byRating} onClick={() => setByRating((v) => !v)}>Highest rated first</Chip>
        </div>
      </div>
      {children}

      {shown.length === 0 ? (
        <p className="py-16 text-center text-[15px] text-muted">None of these books is on your shelves yet.</p>
      ) : (
        <div className="grid gap-x-5 gap-y-4 [grid-template-columns:repeat(auto-fit,minmax(min(520px,100%),1fr))]">
          {shown.map((book) => {
            const shelf = shelfOf(book);
            const href = `/book/${book.id}`;
            return (
              <div key={book.id} className="flex gap-4 rounded-2xl border border-border bg-surface p-[18px] sm:gap-5">
                <Link href={href} aria-label={book.title} className="w-[84px] shrink-0 self-start">
                  <Cover book={book} size="sm" />
                </Link>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <Link href={href} className="font-reading text-[21px] leading-[1.2] text-foreground">{book.title}</Link>
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
                    {book.meta}
                    {book.free ? (
                      <span className="pill pill-ok" title="Public domain: a free EPUB is linked, ready to narrate">
                        <Icon name="headphones" size={13} />
                        Free edition
                      </span>
                    ) : null}
                  </span>
                  {book.blurb ? <p className="mt-0.5 line-clamp-2 text-sm leading-[1.45] text-body">{book.blurb}</p> : null}
                  <div className="mt-auto flex flex-wrap items-center justify-between gap-x-3 gap-y-2 pt-2">
                    {book.rating ? (
                      <span className="flex items-baseline gap-1.5">
                        <span className="flex items-center gap-1 font-reading text-[22px] text-accent tabular-nums">
                          <Icon name="star" size={16} />
                          {stars(book.rating.average)}
                        </span>
                        <span className="text-[13px] text-muted">
                          {SOURCE_NAMES[book.rating.source]} · {plural(book.rating.count, "rating")}
                        </span>
                      </span>
                    ) : (
                      <span className="text-[13px] text-muted">No ratings yet</span>
                    )}
                    {shelf ? (
                      <span className="flex h-11 items-center gap-1.5 text-sm font-semibold text-foreground">
                        <Icon name="check" size={16} />
                        {SHELF_LINES[shelf]}
                      </span>
                    ) : (
                      <form
                        action={async (form) => {
                          await shelfAction(form);
                          setAdded((ids) => [...ids, book.id]);
                        }}
                      >
                        <input type="hidden" name="bookId" value={book.id} />
                        <input type="hidden" name="intent" value="status" />
                        <input type="hidden" name="status" value="want" />
                        <SubmitButton className="btn btn-inset px-3.5 text-sm" pendingLabel="Adding…" aria-label={`Want to read: ${book.title}`}>
                          <Icon name="plus" size={16} />
                          Want to read
                        </SubmitButton>
                      </form>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
