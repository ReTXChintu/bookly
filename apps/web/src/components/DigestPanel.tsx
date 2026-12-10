"use client";

import { useState, useTransition } from "react";
import { digestAction } from "@/app/actions";
import { day, plural } from "@/components/format";
import type { Digest } from "@/lib/types";

function hostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function Points({ title, accent = false, points }: { title: string; accent?: boolean; points: string[] }) {
  return (
    <div className="flex flex-col gap-2">
      <h3 className={`eyebrow ${accent ? "text-accent" : ""}`}>{title}</h3>
      <ul className="flex list-disc flex-col gap-2 pl-[18px] font-reading text-base leading-normal">
        {points.map((point) => (
          <li key={point}>{point}</li>
        ))}
      </ul>
    </div>
  );
}

/** What reviewers say about the book, written by Claude from reviews it finds on the web. */
export function DigestPanel({ bookId, digest, configured }: { bookId: string; digest?: Digest; configured: boolean }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string>();

  const generate = () =>
    startTransition(async () => {
      setError(undefined);
      const result = await digestAction(bookId);
      if (result.error) setError(result.error);
    });

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="title-section">Review digest</h2>
          {digest ? (
            <span className="hint" suppressHydrationWarning>
              Written by Claude from {plural(digest.sources.length, "source")}. Updated {day(digest.createdAt)}.
            </span>
          ) : null}
        </div>
        {configured ? (
          <button type="button" onClick={generate} disabled={pending} className="btn">
            {pending ? "Reading reviews… (about a minute)" : digest ? "Refresh" : "Summarise reviews"}
          </button>
        ) : null}
      </div>

      {error ? <p className="notice notice-danger" role="alert">{error}</p> : null}

      {!digest ? (
        <p className="rounded-[14px] bg-surface-2 px-[18px] py-4 text-[15px] leading-normal text-body">
          {configured
            ? "Claude searches the web for reviews of this book and writes a short summary with links to its sources."
            : "Add a Claude API key in Admin to get a summary of this book’s reviews."}
        </p>
      ) : (
        <>
          <p className="max-w-[68ch] font-reading text-base leading-[1.6]">{digest.summary}</p>
          <div className="grid gap-x-8 gap-y-5 [grid-template-columns:repeat(auto-fit,minmax(min(280px,100%),1fr))]">
            {digest.praise.length ? <Points title="What readers praise" accent points={digest.praise} /> : null}
            {digest.complaints.length ? <Points title="What readers criticise" points={digest.complaints} /> : null}
          </div>
          {digest.bestFor ? (
            <div className="flex flex-col gap-1.5 rounded-[14px] bg-surface-2 px-[18px] py-4">
              <h3 className="eyebrow">Who it is for</h3>
              <p className="font-reading text-base leading-normal">{digest.bestFor}</p>
            </div>
          ) : null}
          {digest.sources.length ? (
            <div className="flex flex-col gap-2">
              <h3 className="eyebrow">Sources</h3>
              <ul className="flex flex-col gap-1.5 text-sm">
                {digest.sources.map((s) => (
                  <li key={s.url} className="break-words">
                    <a href={s.url} target="_blank" rel="noreferrer" className="link">{s.title}</a>
                    <span className="text-muted"> · {hostname(s.url)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <p className="hint">It can be wrong; open the sources for the full reviews.</p>
        </>
      )}
    </section>
  );
}
