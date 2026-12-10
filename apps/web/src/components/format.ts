import type { Book, Rating, RatingSource, ShelfStatus } from "@/lib/types";

export const SOURCE_NAMES: Record<RatingSource, string> = { google: "Google Books", openlibrary: "Open Library" };

export const SHELF_NAMES: Record<ShelfStatus, string> = {
  reading: "Reading now",
  want: "Want to read",
  read: "Finished",
  library: "Library",
};

export type SourcedRating = Rating & { source: RatingSource };

/** A book's ratings, the one with the most votes behind it first. */
export function ratingsOf(book: Pick<Book, "ratings">): SourcedRating[] {
  return (Object.entries(book.ratings) as [RatingSource, Rating][])
    .map(([source, rating]) => ({ source, ...rating }))
    .sort((a, b) => b.count - a.count);
}

/** 4.29, 4.2 or 4.0: two decimals only when the source gives them. */
export function stars(average: number): string {
  return average.toFixed(2).replace(/0$/, "");
}

/** "2 hours ago", "3 days ago", or the date once it is more than a month back. */
export function ago(iso: string, now = Date.now()): string {
  const minutes = Math.round((now - Date.parse(iso)) / 60_000);
  if (!Number.isFinite(minutes)) return "";
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  if (days <= 30) return `${days} day${days === 1 ? "" : "s"} ago`;
  return `on ${day(iso)}`;
}

/** 4 Dec 2026, the same on the server and in the browser. */
export function day(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

/** 11 h 35 min, 48 min. */
export function hoursMinutes(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? (m ? `${h} h ${m} min` : `${h} h`) : `${m} min`;
}

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count.toLocaleString("en")} ${count === 1 ? one : many}`;
}
