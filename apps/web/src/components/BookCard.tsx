import Link from "next/link";
import { Icon } from "@/components/Icon";
import { RatingLine } from "@/components/reader/RatingLine";
import { ratingsOf } from "@/components/format";
import type { BestRating } from "@/lib/ratings";
import type { Book, Rating, ShelfEntry } from "@/lib/types";

// Cloth colours for books that have no cover picture: [cover, ink].
const CLOTHS: [string, string][] = [
  ["#2e3a59", "#f4efe6"],
  ["#3d5246", "#f1e6d0"],
  ["#5a3a3a", "#f3e3cf"],
  ["#18564a", "#e9f0e6"],
  ["#304773", "#e9e2d2"],
  ["#522514", "#f2e2c4"],
  ["#252a42", "#f5b544"],
  ["#6b2f3a", "#f1dcc8"],
  ["#1f2a44", "#f0c36a"],
  ["#27495a", "#e6eef0"],
  ["#4a3a6b", "#f2eaf5"],
  ["#8a5a2b", "#f7e7cf"],
];

function cloth(title: string): [string, string] {
  let hash = 0;
  for (const char of title) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return CLOTHS[hash % CLOTHS.length];
}

/**
 * A book's cover at 2:3, with the deep cover shadow and a fine inner line. It lifts and turns a
 * little under the pointer when inside a `.tilt` link. Without a picture it is drawn as a
 * typographic cover: the title in the display face on a coloured block. `size` sets the type size.
 */
export function Cover({
  book,
  className = "",
  size = "md",
}: {
  book: Pick<Book, "title" | "coverUrl"> & { authors?: string[]; published?: string };
  className?: string;
  size?: "sm" | "md" | "lg";
}) {
  const [background, ink] = cloth(book.title);
  const radius = size === "sm" ? "rounded-md" : "rounded-[10px]";
  const type = size === "lg" ? "p-6 text-[32px]" : size === "sm" ? "p-2 text-[13px]" : "p-3 text-[17px]";
  const author = book.authors?.[0];
  return (
    <div className={`cv aspect-[2/3] overflow-hidden bg-surface-2 ${radius} ${className}`}>
      {book.coverUrl ? (
        // Covers come from several hosts at fixed small sizes, so the image optimiser adds nothing.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={book.coverUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
      ) : (
        <div className={`flex h-full flex-col justify-between overflow-hidden ${type}`} style={{ background, color: ink }}>
          {size === "lg" && book.published ? (
            <span className="font-sans text-[11px] font-extrabold tracking-[0.2em] text-accent uppercase">{book.published.slice(0, 4)}</span>
          ) : (
            <span />
          )}
          <span className="font-display leading-[1.02] font-bold tracking-[-0.02em] break-words hyphens-auto">{book.title}</span>
          {author ? (
            <span className={`font-sans font-bold tracking-[0.12em] text-accent uppercase ${size === "lg" ? "text-xs" : "text-[8px]"}`}>
              {author.split(" ").pop()}
            </span>
          ) : (
            <span />
          )}
        </div>
      )}
    </div>
  );
}

/** The rating with the most votes behind it. */
export function bestRating(book: Book): Rating | undefined {
  return ratingsOf(book)[0];
}

/** "Audio": the book has narrated chapters. On a cover it is light, in a line of text it is violet. */
export function AudioMark({ onCover = false }: { onCover?: boolean }) {
  return (
    <span
      className={`inline-flex h-[22px] items-center gap-1 rounded-full px-2 font-sans text-xs font-bold ${
        onCover ? "bg-[rgba(11,12,22,0.85)] text-violet" : "bg-violet-soft text-violet"
      }`}
    >
      <Icon name="headphones" size={13} />
      Audio
    </span>
  );
}

/** "Manga" (or "Comic", for a volume read left to right): the book has a volume to read in the page reader. */
export function MangaMark({ onCover = false, comic = false }: { onCover?: boolean; comic?: boolean }) {
  return (
    <span
      className={`inline-flex h-[22px] items-center gap-1 rounded-full px-2 font-sans text-xs font-bold ${
        onCover ? "bg-[rgba(11,12,22,0.85)] text-accent" : "bg-accent-soft text-accent"
      }`}
    >
      <Icon name="pages" size={13} />
      {comic ? "Comic" : "Manga"}
    </span>
  );
}

/** Shown only on books that are in the Google Play Books library. */
export function PlayBooksMark({ onCover = false }: { onCover?: boolean }) {
  return onCover ? (
    <span role="img" aria-label="From Play Books" className="grid h-7 w-7 place-items-center rounded-full bg-[rgba(11,12,22,0.85)] text-ok">
      <Icon name="pb" size={14} />
    </span>
  ) : (
    <span className="inline-flex h-[22px] items-center gap-0.5 rounded-full bg-surface-2 pr-2 pl-1 text-xs font-semibold text-body">
      <Icon name="pb" size={13} className="text-ok" />
      Play Books
    </span>
  );
}

/** A book in a grid or a row: the cover, title, author and its highest rating with the source. */
export function BookCard({
  book,
  shelf,
  hasAudio = false,
  manga,
  rating,
  index = 0,
}: {
  book: Book;
  shelf?: ShelfEntry;
  hasAudio?: boolean;
  /** The reading direction of the book's manga or comic volume, when it has one. */
  manga?: "rtl" | "ltr";
  /** The highest rating Bookly has for it (lib/ratings). */
  rating?: BestRating | null;
  /** Its place in the list, for the staggered entrance. */
  index?: number;
}) {
  const percent = shelf ? Math.round(shelf.progress * 100) : 0;
  return (
    <Link href={`/book/${book.id}`} className="tilt rise group flex min-w-0 flex-col" style={{ "--i": Math.min(index, 12) } as React.CSSProperties}>
      <span className="relative block">
        <Cover book={book} />
        {hasAudio || manga ? (
          <span className="absolute bottom-2 left-2 flex flex-col items-start gap-1">
            {hasAudio ? <AudioMark onCover /> : null}
            {manga ? <MangaMark onCover comic={manga === "ltr"} /> : null}
          </span>
        ) : null}
        {shelf?.owned ? (
          <span className="absolute top-2 right-2 flex">
            <PlayBooksMark onCover />
          </span>
        ) : null}
      </span>
      {shelf && percent > 0 && percent < 100 ? (
        <span className="bar mt-3 block h-1" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label="Reading progress">
          <span style={{ width: `${percent}%` }} />
        </span>
      ) : null}
      <span className="mt-3 line-clamp-2 text-sm leading-[1.3] font-bold text-foreground">{book.title}</span>
      <span className="mt-0.5 truncate text-xs text-muted">{book.authors.join(", ") || "Unknown author"}</span>
      <RatingLine rating={rating} count={false} className="mt-1.5" />
    </Link>
  );
}

export function BookGrid({ children }: { children: React.ReactNode }) {
  return <div className="grid gap-x-5 gap-y-7 [grid-template-columns:repeat(auto-fill,minmax(min(140px,40%),1fr))] sm:[grid-template-columns:repeat(auto-fill,minmax(160px,1fr))]">{children}</div>;
}
