import { Icon } from "@/components/Icon";
import { day, plural } from "@/components/format";
import type { Opinions, ReaderReview } from "@/lib/opinions";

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
      <p className="max-w-[75ch] font-reading text-[16px] leading-[1.6] whitespace-pre-line text-body">{review.text}</p>
    </li>
  );
}

/**
 * What critics and other readers think of the book, from free sources:
 * Wikipedia's reception section, reader reviews from Apple Books, and how
 * Open Library's readers have shelved it.
 */
export function OpinionsPanel({ opinions }: { opinions: Opinions }) {
  const { reception, reviews, readers } = opinions;
  const first = reviews.slice(0, 4);
  const rest = reviews.slice(4);
  if (!reception && reviews.length === 0 && !readers) return null;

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
          {opinions.reviewsUrl ? (
            <p className="hint">
              Reviews written by readers on{" "}
              <a href={opinions.reviewsUrl} target="_blank" rel="noreferrer" className="underline hover:text-foreground">
                Apple Books
              </a>
              , most helpful first.
            </p>
          ) : null}
        </section>
      ) : null}
    </>
  );
}
