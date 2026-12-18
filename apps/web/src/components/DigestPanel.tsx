"use client";

import { useState, useTransition, type CSSProperties } from "react";
import { digestAction } from "@/app/actions";
import { day, plural } from "@/components/format";
import { Glyph } from "@/components/reader/Glyph";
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
      <h3 className={`text-xs font-extrabold tracking-[0.14em] uppercase ${accent ? "text-accent" : "text-muted"}`}>{title}</h3>
      <ul className="flex list-disc flex-col gap-2.5 pl-5 font-reading text-[17px] leading-[1.6] text-foreground">
        {points.map((point, i) => (
          <li key={point} className="rise" style={{ "--i": i } as CSSProperties}>
            {point}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** What reviewers say about the book, written by Claude from reviews it finds on the web, on request. */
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
    <section aria-labelledby="digest" className="rounded-[20px] border border-border bg-surface p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h2 id="digest" className="font-display text-2xl font-semibold tracking-[-0.02em]">Review digest</h2>
          <p className="mt-1 text-[13px] text-muted" suppressHydrationWarning>
            {digest
              ? `Written by Claude from ${plural(digest.sources.length, "source")} · ${day(digest.createdAt)}`
              : "Claude reads the reviews it finds on the web and sums them up on request · costs a few cents"}
          </p>
        </div>
        {configured ? (
          <button
            type="button"
            onClick={generate}
            disabled={pending}
            className={`inline-flex min-h-[46px] items-center gap-2 rounded-full px-5 text-[15px] font-extrabold transition hover:brightness-110 active:scale-[0.97] disabled:opacity-70 ${
              digest ? "border border-white/14 bg-surface text-foreground" : "bg-accent text-accent-contrast"
            }`}
          >
            <Glyph name="sparkle" size={18} />
            {pending ? "Reading reviews…" : digest ? "Write it again" : "Write a digest"}
          </button>
        ) : null}
      </div>

      {error ? (
        <p className="notice notice-danger mt-4" role="alert">
          {error}
        </p>
      ) : null}

      {pending ? (
        <div role="status" aria-label="Writing the digest, about a minute" className="mt-[18px]">
          <div className="sk h-3.5 w-[92%] rounded-md" />
          <div className="sk mt-3 h-3.5 w-[78%] rounded-md" />
          <div className="sk mt-3 h-3.5 w-[85%] rounded-md" />
          <p className="mt-3 text-xs text-muted">This takes about a minute.</p>
        </div>
      ) : !digest ? (
        !configured ? <p className="mt-4 rounded-[14px] bg-surface-2 px-[18px] py-4 text-[15px] text-body">Add a Claude API key in Admin › Settings to get a summary of this book’s reviews.</p> : null
      ) : (
        <div className="mt-[18px] flex flex-col gap-5 rounded-[14px] border border-[rgba(245,181,68,0.3)] bg-accent-soft p-5">
          <p className="font-reading text-[17px] leading-[1.6]">{digest.summary}</p>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(280px,100%),1fr))] gap-x-8 gap-y-5">
            {digest.praise.length ? <Points title="What readers praise" accent points={digest.praise} /> : null}
            {digest.complaints.length ? <Points title="What readers criticise" points={digest.complaints} /> : null}
          </div>
          {digest.bestFor ? (
            <div>
              <h3 className="text-xs font-extrabold tracking-[0.14em] text-muted uppercase">Who it is for</h3>
              <p className="mt-1.5 font-reading text-base leading-normal">{digest.bestFor}</p>
            </div>
          ) : null}
          {digest.sources.length ? (
            <div>
              <h3 className="text-xs font-extrabold tracking-[0.14em] text-muted uppercase">Sources</h3>
              <ul className="mt-2 flex flex-col gap-1.5 text-sm">
                {digest.sources.map((s) => (
                  <li key={s.url} className="break-words">
                    <a href={s.url} target="_blank" rel="noreferrer" className="link">{s.title}</a>
                    <span className="text-muted"> · {hostname(s.url)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <p className="text-xs text-body">It can be wrong; open the sources for the full reviews.</p>
        </div>
      )}
    </section>
  );
}
