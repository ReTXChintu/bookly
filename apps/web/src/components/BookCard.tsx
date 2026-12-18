import Link from "next/link";
import { Icon } from "@/components/Icon";
import { ratingsOf, stars } from "@/components/format";
import type { Book, Rating, ShelfEntry } from "@/lib/types";

// Cloth colours for books that have no cover picture: [cover, ink].
const CLOTHS: [string, string][] = [
  ["#3d5246", "#f1e6d0"],
  ["#5a3a3a", "#f3e3cf"],
  ["#b5622e", "#1a120b"],
  ["#2f3e57", "#e9e2d2"],
  ["#cfc4a6", "#2a241a"],
  ["#8fa3a8", "#14201f"],
  ["#23302b", "#d9e0c8"],
  ["#6b2f3a", "#f1dcc8"],
  ["#1f2a44", "#f0c36a"],
  ["#7a2a1c", "#f2e2c4"],
  ["#27495a", "#e6eef0"],
  ["#d8b98a", "#3a2413"],
  ["#7d6a8a", "#f2eaf5"],
  ["#8a5a2b", "#f7e7cf"],
];

function cloth(title: string): [string, string] {
  let hash = 0;
  for (const char of title) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return CLOTHS[hash % CLOTHS.length];
}

/**
 * A book's cover at 2:3 with 4 px corners. Without a picture it is drawn as a
 * plain cloth cover with the title on it. `size` sets the title's type size.
 */
export function Cover({
  book,
  className = "",
  size = "md",
}: {
  book: Pick<Book, "title" | "coverUrl">;
  className?: string;
  size?: "sm" | "md" | "lg";
}) {
  const [background, ink] = cloth(book.title);
  const type = size === "lg" ? "p-6 text-[28px] font-medium text-center" : size === "sm" ? "px-2 py-2.5 text-[13px] font-semibold" : "px-2.5 py-3 text-[15px] font-semibold";
  return (
    <div
      className={`aspect-[2/3] overflow-hidden rounded bg-surface-2 ${size === "lg" ? "rounded-md shadow-[0_18px_40px_var(--cover-shadow)]" : "shadow-[0_6px_16px_var(--cover-shadow)]"} ${className}`}
    >
      {book.coverUrl ? (
        // Covers come from several hosts at fixed small sizes, so the image optimiser adds nothing.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={book.coverUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
      ) : (
        <div className={`h-full overflow-hidden font-reading leading-[1.15] break-words ${type}`} style={{ background, color: ink }}>
          {book.title}
        </div>
      )}
    </div>
  );
}

/** The rating with the most votes behind it. */
export function bestRating(book: Book): Rating | undefined {
  return ratingsOf(book)[0];
}

/** "Audio": the book has narrated chapters. On a cover it is light, in a line of text it is the accent. */
export function AudioMark({ onCover = false }: { onCover?: boolean }) {
  return (
    <span
      className={`inline-flex h-[22px] items-center gap-1 rounded-full px-2 font-sans text-xs font-bold ${
        onCover ? "bg-[#fff8f1] text-[#7a3913]" : "bg-accent text-accent-contrast"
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
        onCover ? "bg-[#fff8f1] text-[#7a3913]" : "bg-accent text-accent-contrast"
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
    <span role="img" aria-label="From Play Books" className="grid h-[22px] w-[22px] place-items-center rounded-full bg-[rgba(20,18,15,0.78)] text-[#f7f4ee]">
      <Icon name="pb" size={13} />
    </span>
  ) : (
    <span className="inline-flex h-[22px] items-center gap-0.5 rounded-full bg-surface-2 pr-2 pl-1 text-xs font-semibold text-body">
      <Icon name="pb" size={13} />
      Play Books
    </span>
  );
}

/** A book on a shelf: cover, title, author and the best rating. */
export function BookCard({
  book,
  shelf,
  hasAudio = false,
  manga,
}: {
  book: Book;
  shelf?: ShelfEntry;
  hasAudio?: boolean;
  /** The reading direction of the book's manga or comic volume, when it has one. */
  manga?: "rtl" | "ltr";
}) {
  const rating = bestRating(book);
  const percent = shelf ? Math.round(shelf.progress * 100) : 0;
  return (
    <Link href={`/book/${book.id}`} className="group flex min-w-0 flex-col gap-1">
      <span className="relative mb-1 block">
        <Cover book={book} className="transition group-hover:opacity-90" />
        {hasAudio || manga ? (
          <span className="absolute bottom-2 left-2 flex flex-col items-start gap-1">
            {hasAudio ? <AudioMark onCover /> : null}
            {manga ? <MangaMark onCover comic={manga === "ltr"} /> : null}
          </span>
        ) : null}
        {shelf?.owned ? (
          <span className="absolute right-2 bottom-2 flex">
            <PlayBooksMark onCover />
          </span>
        ) : null}
      </span>
      {shelf && percent > 0 && percent < 100 ? (
        <span className="bar mb-0.5 block h-1" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label="Reading progress">
          <span style={{ width: `${percent}%` }} />
        </span>
      ) : null}
      <span className="truncate text-sm leading-[1.3] font-semibold text-foreground">{book.title}</span>
      <span className="truncate text-[13px] text-muted">{book.authors.join(", ") || "Unknown author"}</span>
      {rating ? (
        <span className="flex items-center gap-1 text-[13px] font-semibold text-foreground tabular-nums">
          <Icon name="star" size={13} className="text-accent" />
          {stars(rating.average)}
        </span>
      ) : null}
    </Link>
  );
}

export function BookGrid({ children }: { children: React.ReactNode }) {
  return <div className="grid gap-x-4 gap-y-6 sm:gap-x-5 [grid-template-columns:repeat(auto-fill,minmax(min(100px,100%),1fr))] sm:[grid-template-columns:repeat(auto-fill,minmax(116px,1fr))]">{children}</div>;
}
