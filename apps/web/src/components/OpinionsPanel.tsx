import { Icon } from "@/components/Icon";
import { day, plural } from "@/components/format";
import type { CriticReview, Discussion, Opinions, ReaderReview } from "@/lib/opinions";

const linkClass = "underline decoration-border underline-offset-4 hover:decoration-current";

function Review({ review }: { review: ReaderReview }) {
  return (
    <li className="flex flex-col gap-2 rounded-[14px] border border-border bg-surface px-[18px] py-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        {review.rating ? (
          <span className="flex text-accent" role="img" aria-label={`${review.rating} out of 5 stars`}>
            {[1, 2, 3, 4, 5].map((n) => (
              <Icon key={n} name={n <= review.rating! ? "star" : "starOff"} size={16} />
            ))}
          </span>
        ) : null}
        <span className="text-[13px] text-muted">
          {review.author} on {review.sourceName}
          {review.date ? `, ${day(review.date)}` : ""}
        </span>
      </div>
      {review.title ? <p className="font-semibold">{review.title}</p> : null}
      {review.spoiler ? (
        <details className="group">
          <summary className="link flex min-h-11 cursor-pointer list-none items-center gap-1.5 text-sm [&::-webkit-details-marker]:hidden">
            <Icon name="down" size={16} className="transition group-open:rotate-180" />
            <span className="group-open:hidden">Contains spoilers. Show the review</span>
            <span className="hidden group-open:inline">Hide the review</span>
          </summary>
          <p className="mt-1 max-w-[75ch] font-reading text-[16px] leading-[1.6] whitespace-pre-line text-body">{review.text}</p>
        </details>
      ) : (
        <p className="max-w-[75ch] font-reading text-[16px] leading-[1.6] whitespace-pre-line text-body">{review.text}</p>
      )}
    </li>
  );
}

function Critic({ review }: { review: CriticReview }) {
  return (
    <li className="flex flex-col gap-2 rounded-[14px] border border-border bg-surface px-[18px] py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <a href={review.url} target="_blank" rel="noreferrer" className={`min-w-0 font-semibold break-words ${linkClass}`}>
          {review.headline}
        </a>
        <span className="text-[13px] text-muted">
          {review.sourceName}
          {review.date ? `, ${day(review.date)}` : ""}
        </span>
      </div>
      {review.summary ? <p className="max-w-[75ch] font-reading text-[16px] leading-[1.6] text-body">{review.summary}</p> : null}
    </li>
  );
}

function Thread({ thread }: { thread: Discussion }) {
  return (
    <li className="flex min-w-0 flex-col gap-2 rounded-[14px] border border-border bg-surface px-[18px] py-4">
      <a href={thread.url} target="_blank" rel="noreferrer" className={`font-semibold leading-snug break-words ${linkClass}`}>
        {thread.title}
      </a>
      <span className="text-[13px] text-muted">
        r/{thread.subreddit} · {plural(thread.score, "point")} · {plural(thread.comments, "comment")} · {day(thread.date)}
      </span>
      {thread.quotes.length > 0 ? (
        <div className="mt-1 flex flex-col gap-3">
          {thread.quotes.map((quote, i) => (
            <blockquote key={i} className="flex flex-col gap-1 border-l-2 border-border pl-3.5">
              <p className="max-w-[75ch] font-reading text-[15px] leading-[1.55] break-words text-body">{quote.text}</p>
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
 * What critics and other readers think of the book: Wikipedia's reception
 * section, reader reviews from Apple Books and Hardcover, how Open Library's
 * readers have shelved it, the New York Times's reviews and best-seller run,
 * and Reddit threads about it.
 */
export function OpinionsPanel({ opinions }: { opinions: Opinions }) {
  const { reception, reviews, readers, bestseller } = opinions;
  const critics = opinions.critics ?? [];
  const discussions = opinions.discussions ?? [];
  const first = reviews.slice(0, 4);
  const rest = reviews.slice(4);
  // Copies kept before Hardcover was added name only Apple's page.
  const reviewLinks = opinions.reviewLinks ?? (opinions.reviewsUrl ? [{ name: "Apple Books", url: opinions.reviewsUrl }] : []);
  if (!reception && reviews.length === 0 && !readers && critics.length === 0 && !bestseller && discussions.length === 0) return null;

  return (
    <>
      {readers ? (
        <p className="rounded-[14px] bg-surface-2 px-[18px] py-3 text-[15px] text-body">
          On Open Library, {plural(readers.wantToRead, "reader")} want to read it, {readers.reading.toLocaleString("en")} are reading it and{" "}
          {readers.read.toLocaleString("en")} have read it.
        </p>
      ) : null}

      {reception ? (
        <section className="flex flex-col gap-3">
          <h2 className="title-section">What critics said</h2>
          <div className="flex max-w-[75ch] flex-col gap-3">
            {reception.paragraphs.map((paragraph, i) => (
              <div key={i}>
                {paragraph.heading ? <h3 className="mb-1 text-[15px] font-semibold">{paragraph.heading}</h3> : null}
                <p className="font-reading text-[16px] leading-[1.6] text-body">{paragraph.text}</p>
              </div>
            ))}
          </div>
          <p className="hint">
            From the Wikipedia article{" "}
            <a href={reception.url} target="_blank" rel="noreferrer" className="underline hover:text-foreground">
              {reception.article}
            </a>
            , under the CC BY-SA licence.
          </p>
        </section>
      ) : null}

      {reviews.length > 0 ? (
        <section className="flex flex-col gap-3">
          <h2 className="title-section">Reader reviews</h2>
          <ul className="flex flex-col gap-3">
            {first.map((review, i) => (
              <Review key={i} review={review} />
            ))}
          </ul>
          {rest.length > 0 ? (
            <details>
              <summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold text-accent">Show {plural(rest.length, "more review")}</summary>
              <ul className="mt-2 flex flex-col gap-3">
                {rest.map((review, i) => (
                  <Review key={i} review={review} />
                ))}
              </ul>
            </details>
          ) : null}
          {reviewLinks.length > 0 ? (
            <p className="hint">
              Reviews written by readers on <SourceLinks links={reviewLinks} />, most helpful first.
            </p>
          ) : null}
        </section>
      ) : null}

      {critics.length > 0 || bestseller ? (
        <section className="flex flex-col gap-3">
          <h2 className="title-section">From the press</h2>
          {bestseller ? <p className="rounded-[14px] bg-surface-2 px-[18px] py-3 text-[15px] text-body">{bestsellerLine(bestseller)}</p> : null}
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
        <section className="flex flex-col gap-3">
          <h2 className="title-section">Talked about on Reddit</h2>
          <ul className="flex flex-col gap-3">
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
