import type { CSSProperties } from "react";
import { day, plural } from "@/components/format";
import { Glyph } from "@/components/reader/Glyph";
import { score } from "@/components/reader/RatingLine";
import type { CriticReview, Discussion, Opinions, ReaderReview, SourceRating } from "@/lib/opinions";
import type { Reception } from "@/lib/sources/wikipedia";

const linkClass = "underline decoration-white/20 underline-offset-4 hover:decoration-current";
const heading = "font-display text-[28px] font-semibold tracking-[-0.02em]";
const card = "rounded-[20px] border border-border bg-surface";
const rise = (i: number) => ({ "--i": Math.min(i, 10) }) as CSSProperties;

function Stars({ value, size = 15 }: { value: number; size?: number }) {
  return (
    <span className="flex gap-0.5 text-accent" role="img" aria-label={`${value} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Glyph key={n} name="star" size={size} fill={n <= value ? "var(--accent)" : "none"} />
      ))}
    </span>
  );
}

/** Open Library's star histogram and how its readers shelved the book, side by side. */
export function OpenLibraryCards({ rating, readers }: { rating?: Pick<SourceRating, "average" | "count" | "stars">; readers?: Opinions["readers"] }) {
  const stars = rating?.stars;
  if (!stars && !readers) return null;
  const most = stars ? Math.max(1, ...stars) : 1;
  return (
    <section aria-labelledby="ol-heading" className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,300px),1fr))] gap-5">
      {stars && rating ? (
        <div className={`${card} p-[22px]`}>
          <h2 id="ol-heading" className="eyebrow">Open Library · {plural(rating.count, "rating")}</h2>
          <div className="mt-2.5 mb-3.5 flex items-baseline gap-2.5">
            <span className="font-display text-5xl leading-none font-semibold">{score(rating.average)}</span>
            <span className="text-sm text-muted">out of 5</span>
          </div>
          {[5, 4, 3, 2, 1].map((n, i) => (
            <div key={n} className="mt-2 flex items-center gap-2.5">
              <span className="w-[46px] text-[13px] text-body">{n} star</span>
              <span className="h-2 flex-1 overflow-hidden rounded-lg bg-track">
                <span className="grow block h-full rounded-lg bg-accent" style={{ width: `${(stars[n - 1] / most) * 100}%`, animationDelay: `${200 + i * 90}ms` }} />
              </span>
              <span className="w-[42px] text-right text-[13px] text-muted tabular-nums">{stars[n - 1].toLocaleString("en")}</span>
            </div>
          ))}
        </div>
      ) : null}
      {readers ? (
        <div className={`${card} p-[22px]`}>
          <h3 className="eyebrow">Open Library readers</h3>
          <dl className="mt-4 flex flex-col gap-4">
            {(
              [
                ["Want to read", readers.wantToRead, "text-accent"],
                ["Reading", readers.reading, "text-violet"],
                ["Read", readers.read, "text-ok"],
              ] as const
            ).map(([label, value, colour], i) => (
              <div key={label} className="rise flex items-baseline justify-between gap-3 border-b border-border pb-3.5" style={rise(i)}>
                <dt className="text-sm text-body">{label}</dt>
                <dd className={`font-display text-[32px] font-semibold tabular-nums ${colour}`}>{value.toLocaleString("en")}</dd>
              </div>
            ))}
          </dl>
        </div>
      ) : null}
    </section>
  );
}

/** What critics said: the Reception section of the book's Wikipedia article, a card per passage. */
export function CriticsSection({ reception }: { reception: Reception }) {
  return (
    <section aria-labelledby="critics">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 id="critics" className={heading}>Critics</h2>
        <span className="text-[13px] text-muted">
          Wikipedia —{" "}
          <a href={reception.url} target="_blank" rel="noreferrer" className={linkClass}>
            “{reception.article}”
          </a>
          , Reception · CC BY-SA
        </span>
      </div>
      <div className="mt-4 grid grid-cols-[repeat(auto-fit,minmax(min(100%,320px),1fr))] gap-4">
        {reception.paragraphs.map((paragraph, i) => (
          <figure key={i} className={`rise lift-card m-0 ${card} border-l-[3px] border-l-accent p-[22px]`} style={rise(i)}>
            <figcaption className="text-xs font-extrabold tracking-[0.14em] text-accent uppercase">{paragraph.heading ?? "Wikipedia"}</figcaption>
            <blockquote className="mt-2.5 font-reading text-[17px] leading-[1.65] text-[#e6e1d8]">{paragraph.text}</blockquote>
          </figure>
        ))}
      </div>
    </section>
  );
}

function Review({ review, i }: { review: ReaderReview; i: number }) {
  const text = <p className="font-reading text-base leading-[1.6] whitespace-pre-line text-[#e6e1d8]">{review.text}</p>;
  return (
    <li className={`rise flex flex-col gap-2 ${card} px-5 py-[18px]`} style={rise(i)}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        {review.rating ? <Stars value={review.rating} /> : <span />}
        <span className="text-[13px] text-muted">
          {review.author} on {review.sourceName}
          {review.date ? `, ${day(review.date)}` : ""}
        </span>
      </div>
      {review.title ? <p className="font-bold">{review.title}</p> : null}
      {review.spoiler ? (
        <details className="group">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 text-sm font-bold text-accent [&::-webkit-details-marker]:hidden">
            <Glyph name="down" size={16} className="transition group-open:rotate-180" />
            <span className="group-open:hidden">Contains spoilers. Show the review</span>
            <span className="hidden group-open:inline">Hide the review</span>
          </summary>
          <div className="mt-1">{text}</div>
        </details>
      ) : (
        text
      )}
    </li>
  );
}

function Critic({ review }: { review: CriticReview }) {
  return (
    <li className={`flex flex-col gap-2 ${card} border-l-[3px] border-l-accent px-5 py-[18px]`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <a href={review.url} target="_blank" rel="noreferrer" className={`min-w-0 font-bold break-words ${linkClass}`}>
          {review.headline}
        </a>
        <span className="text-[13px] text-muted">
          {review.sourceName}
          {review.date ? `, ${day(review.date)}` : ""}
        </span>
      </div>
      {review.summary ? <p className="font-reading text-base leading-[1.6] text-[#e6e1d8]">{review.summary}</p> : null}
    </li>
  );
}

function Thread({ thread }: { thread: Discussion }) {
  return (
    <li className={`flex min-w-0 flex-col gap-2 ${card} px-5 py-[18px]`}>
      <a href={thread.url} target="_blank" rel="noreferrer" className={`leading-snug font-bold break-words ${linkClass}`}>
        {thread.title}
      </a>
      <span className="text-[13px] text-muted">
        r/{thread.subreddit} · {plural(thread.score, "point")} · {plural(thread.comments, "comment")} · {day(thread.date)}
      </span>
      {thread.quotes.length > 0 ? (
        <div className="mt-1 flex flex-col gap-3">
          {thread.quotes.map((quote, i) => (
            <blockquote key={i} className="flex flex-col gap-1 border-l-2 border-violet pl-3.5">
              <p className="font-reading text-[15px] leading-[1.55] break-words text-body">{quote.text}</p>
              <footer className="text-[13px] text-muted">
                u/{quote.author} · {plural(quote.score, "point")}
              </footer>
            </blockquote>
          ))}
        </div>
      ) : null}
    </li>
  );
}

/** "Apple Books and Hardcover", each a link. */
function SourceLinks({ links }: { links: { name: string; url: string }[] }) {
  return links.map((link, i) => (
    <span key={link.url}>
      {i > 0 ? (i === links.length - 1 ? " and " : ", ") : null}
      <a href={link.url} target="_blank" rel="noreferrer" className="underline hover:text-foreground">
        {link.name}
      </a>
    </span>
  ));
}

/** "for 12 weeks, reaching No. 1 on Hardcover Fiction" */
function bestsellerLine({ weeks, bestRank, lists, firstDate }: NonNullable<Opinions["bestseller"]>): string {
  const where = lists.length ? ` on ${lists.join(" and ")}` : "";
  const since = firstDate ? `, first listed ${day(firstDate)}` : "";
  return `On The New York Times best-seller list for ${plural(weeks, "week")}, reaching No. ${bestRank}${where}${since}.`;
}

/**
 * What other readers and the press think of the book: reader reviews from Apple Books and
 * Hardcover, the New York Times's reviews and best-seller run, and Reddit threads about it. (The
 * Wikipedia critics and Open Library's numbers have their own sections, above.)
 */
export function OpinionsPanel({ opinions }: { opinions: Opinions }) {
  const { reviews, bestseller } = opinions;
  const critics = opinions.critics ?? [];
  const discussions = opinions.discussions ?? [];
  const first = reviews.slice(0, 4);
  const rest = reviews.slice(4);
  // Copies kept before Hardcover was added name only Apple's page.
  const reviewLinks = opinions.reviewLinks ?? (opinions.reviewsUrl ? [{ name: "Apple Books", url: opinions.reviewsUrl }] : []);

  return (
    <>
      {reviews.length > 0 ? (
        <section aria-labelledby="reader-reviews" className="flex flex-col gap-4">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h2 id="reader-reviews" className={heading}>Reader reviews</h2>
            {reviewLinks.length > 0 ? (
              <span className="text-[13px] text-muted">
                From <SourceLinks links={reviewLinks} />, most helpful first
              </span>
            ) : null}
          </div>
          <ul className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,320px),1fr))] gap-4">
            {first.map((review, i) => (
              <Review key={i} review={review} i={i} />
            ))}
          </ul>
          {rest.length > 0 ? (
            <details>
              <summary className="min-h-11 cursor-pointer py-2 text-sm font-bold text-accent">Show {plural(rest.length, "more review")}</summary>
              <ul className="mt-2 grid grid-cols-[repeat(auto-fit,minmax(min(100%,320px),1fr))] gap-4">
                {rest.map((review, i) => (
                  <Review key={i} review={review} i={i} />
                ))}
              </ul>
            </details>
          ) : null}
        </section>
      ) : null}

      {critics.length > 0 || bestseller ? (
        <section aria-labelledby="press" className="flex flex-col gap-4">
          <h2 id="press" className={heading}>From the press</h2>
          {bestseller ? <p className="rounded-[14px] bg-accent-soft px-[18px] py-3 text-[15px] text-foreground">{bestsellerLine(bestseller)}</p> : null}
          {critics.length > 0 ? (
            <ul className="flex flex-col gap-3">
              {critics.map((review) => (
                <Critic key={review.url} review={review} />
              ))}
            </ul>
          ) : null}
          <p className="hint">
            Data provided by{" "}
            <a href="https://developer.nytimes.com" target="_blank" rel="noreferrer" className="underline hover:text-foreground">
              The New York Times
            </a>
            . Reviews open on nytimes.com.
          </p>
        </section>
      ) : null}

      {discussions.length > 0 ? (
        <section aria-labelledby="reddit" className="flex flex-col gap-4">
          <h2 id="reddit" className={heading}>Talked about on Reddit</h2>
          <ul className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,360px),1fr))] gap-4">
            {discussions.map((thread) => (
              <Thread key={thread.url} thread={thread} />
            ))}
          </ul>
          <p className="hint">Threads in Reddit’s book communities that name the book, the most talked-about first, with a few of their top comments.</p>
        </section>
      ) : null}
    </>
  );
}
