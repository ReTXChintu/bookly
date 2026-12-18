"use client";

import Link from "next/link";
import { useState, type CSSProperties } from "react";
import { shelfAction } from "@/app/actions";
import { Cover } from "@/components/BookCard";
import { SubmitButton } from "@/components/SubmitButton";
import { SHELF_NAMES } from "@/components/format";
import { Glyph } from "@/components/reader/Glyph";
import { score } from "@/components/reader/RatingLine";
import type { BestRating } from "@/lib/ratings";
import type { ShelfStatus } from "@/lib/types";

export type SearchResult = {
  id: string;
  title: string;
  author?: string;
  meta: string;
  blurb?: string;
  coverUrl?: string;
  /** The highest rating Bookly has, with its source. */
  rating?: BestRating | null;
  shelf?: ShelfStatus;
  /** Public domain: a free edition can be narrated (Project Gutenberg or Internet Archive). */
  free?: boolean;
};

const SHELF_LINES: Record<ShelfStatus, string> = {
  want: `On your ${SHELF_NAMES.want} shelf`,
  reading: "You are reading this",
  read: `On your ${SHELF_NAMES.read} shelf`,
  library: "In your Play Books library",
};

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`min-h-10 rounded-full border px-4 text-[13px] font-bold transition hover:brightness-125 active:scale-[0.97] ${
        on ? "border-accent bg-accent text-accent-contrast" : "border-white/12 bg-surface text-body"
      }`}
    >
      {children}
    </button>
  );
}

/** The results of a search, with the ways of narrowing and ordering them. */
export function SearchResults({ results }: { results: SearchResult[] }) {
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
      <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Narrow the results">
        <Chip on={!onlyMine} onClick={() => setOnlyMine(false)}>All {results.length}</Chip>
        <Chip on={onlyMine} onClick={() => setOnlyMine(true)}>On my shelves {mine.length}</Chip>
        <Chip on={byRating} onClick={() => setByRating((v) => !v)}>Highest rated first</Chip>
      </div>

      {shown.length === 0 ? (
        <p className="py-16 text-center text-[15px] text-muted">None of these books is on your shelves yet.</p>
      ) : (
        <div className="mt-[18px] grid grid-cols-[repeat(auto-fill,minmax(min(100%,440px),1fr))] gap-3.5">
          {shown.map((book, i) => {
            const shelf = shelfOf(book);
            const href = `/book/${encodeURIComponent(book.id)}`;
            return (
              <article
                key={book.id}
                className="tilt lift-card rise relative flex items-center gap-[18px] rounded-[20px] border border-border bg-surface p-4"
                style={{ "--i": Math.min(i, 12) } as CSSProperties}
              >
                <Cover book={{ title: book.title, coverUrl: book.coverUrl, authors: book.author ? [book.author] : [] }} size="sm" className="w-[68px] shrink-0" />
                <div className="flex min-w-0 flex-1 flex-col gap-[3px]">
                  {/* The whole card opens the book; the shelf button sits above the link. */}
                  <Link href={href} className="font-display text-xl leading-tight font-semibold tracking-[-0.01em] text-foreground after:absolute after:inset-0 after:rounded-[20px]">
                    {book.title}
                  </Link>
                  <span className="text-sm text-body">{book.meta}</span>
                  <span className="mt-1 flex flex-wrap items-center gap-2">
                    {book.rating ? (
                      <span className="text-[13px] font-bold text-accent">
                        <Glyph name="star" size={13} fill="var(--accent)" strokeWidth={0} className="mr-1 inline align-[-2px]" />
                        {score(book.rating.average)} · {book.rating.name}{" "}
                        <span className="font-semibold text-muted">
                          ({book.rating.count.toLocaleString("en")}
                          {book.rating.few ? ", few ratings" : ""})
                        </span>
                      </span>
                    ) : (
                      <span className="text-[13px] text-muted">No ratings yet</span>
                    )}
                    {book.free ? (
                      <span title="Public domain: a free EPUB can be narrated" className="rounded-full bg-accent px-2.5 py-[3px] text-[11px] font-extrabold tracking-[0.06em] text-accent-contrast uppercase">
                        Free edition
                      </span>
                    ) : null}
                  </span>
                  {book.blurb ? <p className="mt-0.5 line-clamp-2 text-[13px] leading-[1.45] text-muted">{book.blurb}</p> : null}
                  <div className="relative z-10 mt-1.5 flex min-h-10 items-center">
                    {shelf ? (
                      <span className="flex items-center gap-1.5 text-xs font-semibold text-ok">
                        <Glyph name="check" size={15} />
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
                        <SubmitButton
                          className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-accent-soft px-3.5 text-[13px] font-bold text-accent transition hover:brightness-125 active:scale-[0.97] disabled:opacity-60"
                          pendingLabel="Adding…"
                          aria-label={`Want to read: ${book.title}`}
                        >
                          <Glyph name="plus" size={15} />
                          Want to read
                        </SubmitButton>
                      </form>
                    )}
                  </div>
                </div>
                <Glyph name="right" size={20} className="text-muted" />
              </article>
            );
          })}
        </div>
      )}
    </>
  );
}
