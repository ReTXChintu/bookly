import type { BestRating } from "@/lib/ratings";
import { Glyph } from "@/components/reader/Glyph";

/** 4.29, 4.2 or 4.0: two decimals only when the source gives them. */
export function score(average: number): string {
  return average.toFixed(2).replace(/0$/, "");
}

/**
 * The highest rating Bookly has for a book, with its source: "★ 4.5 · Apple Books · 8,104 ratings".
 * A rating from fewer than ten readers says so. Nothing is shown for a book without one.
 */
export function RatingLine({
  rating,
  count = true,
  prefix,
  className = "",
  size = 12,
}: {
  rating: BestRating | null | undefined;
  /** Show how many ratings it is from. */
  count?: boolean;
  /** A muted word before the star, such as "Readers". */
  prefix?: string;
  className?: string;
  size?: number;
}) {
  if (!rating) return null;
  return (
    <span className={`relative block leading-[1.45] text-body ${className}`} style={{ fontSize: size }}>
      {prefix ? <span className="text-muted">{prefix} </span> : null}
      <Glyph name="star" size={size} fill="var(--accent)" strokeWidth={0} className="mr-1 inline align-[-1px] text-accent" />
      <span className="sr-only">Highest rating: </span>
      <b className="font-extrabold text-foreground tabular-nums">{score(rating.average)}</b> · {rating.name}
      {count ? ` · ${rating.count.toLocaleString("en")}\u00a0${rating.count === 1 ? "rating" : "ratings"}` : ""}
      {rating.few ? <span className="text-muted"> (few ratings)</span> : null}
    </span>
  );
}
