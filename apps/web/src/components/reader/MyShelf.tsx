"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { shelfAction } from "@/app/actions";
import { ago } from "@/components/format";
import { Glyph } from "@/components/reader/Glyph";
import { useToast } from "@/components/reader/Toaster";
import type { ShelfEntry, ShelfStatus } from "@/lib/types";

const STATUSES: [ShelfStatus, string][] = [
  ["want", "Want to read"],
  ["reading", "Reading"],
  ["read", "Finished"],
];

/**
 * "My shelf" on a book's page: which shelf, how far, my stars and notes. Each change is saved at
 * once (the progress a moment after the slider stops) and confirmed with a toast.
 */
export function MyShelf({ bookId, title, shelf, follows }: { bookId: string; title: string; shelf: ShelfEntry | null; follows: "audio" | "pages" | null }) {
  const toast = useToast();
  const [pending, start] = useTransition();
  const [percent, setPercent] = useState(shelf ? Math.round(shelf.progress * 100) : 0);
  const [notes, setNotes] = useState(shelf?.notes ?? "");
  const [notesSaved, setNotesSaved] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saved = shelf ? Math.round(shelf.progress * 100) : 0;

  // The page is refreshed after each save (and by listening elsewhere): follow the saved value.
  useEffect(() => {
    const sync = setTimeout(() => setPercent(saved), 0);
    return () => clearTimeout(sync);
  }, [saved]);

  const send = (fields: Record<string, string>, message?: string) =>
    start(async () => {
      const form = new FormData();
      form.set("bookId", bookId);
      for (const [key, value] of Object.entries(fields)) form.set(key, value);
      try {
        await shelfAction(form);
        if (message) toast(message);
      } catch {
        toast("That could not be saved. Try again.");
      }
    });

  const setStatus = (status: ShelfStatus) => {
    if (shelf?.status === status) return;
    send({ intent: "status", status }, `Moved to ${STATUSES.find(([s]) => s === status)?.[1]}`);
  };

  const slide = (value: number) => {
    setPercent(value);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => send({ intent: "progress", percent: String(value) }, value >= 100 ? "Progress saved: 100%" : undefined), 500);
  };

  const rate = (n: number) => {
    const value = shelf?.myRating === n ? 0 : n;
    send({ intent: "rating", rating: String(value) }, value ? `Rated ${value} of 5` : "Rating cleared");
  };

  return (
    <section id="my-shelf" aria-labelledby="my-shelf-heading" className="scroll-mt-4 rounded-[20px] border border-border bg-surface p-[22px]" aria-busy={pending}>
      <h2 id="my-shelf-heading" className="font-display text-[22px] font-semibold">My shelf</h2>
      <div role="group" aria-label="Shelf" className="mt-3.5 flex gap-1 rounded-[14px] border border-border bg-background p-1">
        {STATUSES.map(([value, label]) => {
          const on = shelf?.status === value;
          return (
            <button
              key={value}
              type="button"
              aria-pressed={on}
              disabled={pending}
              onClick={() => setStatus(value)}
              className={`min-h-11 flex-1 rounded-[10px] px-2 text-[13px] font-bold transition hover:brightness-125 active:scale-[0.97] ${on ? "bg-accent text-accent-contrast" : "text-body"}`}
            >
              {label}
            </button>
          );
        })}
      </div>

      {shelf ? (
        <>
          <div className="mt-[18px]">
            <div className="flex items-baseline justify-between">
              <label htmlFor="shelf-progress" className="text-[13px] font-bold text-body">Progress</label>
              <span className="font-display text-[22px] font-semibold text-accent tabular-nums">{percent}%</span>
            </div>
            <input
              id="shelf-progress"
              type="range"
              min={0}
              max={100}
              step={1}
              value={percent}
              onChange={(e) => slide(Number(e.target.value))}
              className="rng rng-gold"
            />
            <p className="hint">
              {follows === "audio" ? "Follows the audiobook as you listen." : follows === "pages" ? "Follows the pages you read." : "Slide to where you are."}
              {shelf.progressAt ? ` Updated ${ago(shelf.progressAt)}.` : ""}
            </p>
          </div>

          <div className="mt-3.5">
            <p className="mb-1.5 text-[13px] font-bold text-body">Your rating</p>
            <div role="group" aria-label="Your rating" className="flex gap-0.5">
              {[1, 2, 3, 4, 5].map((n) => {
                const on = Boolean(shelf.myRating && n <= shelf.myRating);
                return (
                  <button
                    key={n}
                    type="button"
                    disabled={pending}
                    onClick={() => rate(n)}
                    aria-label={`Rate ${n} of 5${shelf.myRating === n ? ", your rating (press to clear)" : ""}`}
                    aria-pressed={shelf.myRating === n}
                    className="grid h-11 w-11 place-items-center rounded-[10px] text-accent transition hover:bg-surface-2 active:scale-[0.9]"
                  >
                    <Glyph name="star" size={28} strokeWidth={1.6} fill={on ? "var(--accent)" : "none"} />
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-3.5">
            <label htmlFor="shelf-notes" className="mb-1.5 block text-[13px] font-bold text-body">Notes</label>
            <textarea
              id="shelf-notes"
              rows={4}
              value={notes}
              onChange={(e) => {
                setNotes(e.target.value);
                setNotesSaved(false);
              }}
              placeholder="Lines you loved, where you stopped, who recommended it…"
              className="w-full resize-y rounded-[14px] border border-border bg-surface-2 px-3.5 py-3 font-reading text-base leading-[1.6] text-foreground placeholder:text-muted"
            />
            <div className="mt-2 flex items-center gap-3">
              <button
                type="button"
                disabled={pending || notes === (shelf.notes ?? "")}
                onClick={() => {
                  send({ intent: "notes", notes });
                  setNotesSaved(true);
                }}
                className="min-h-10 rounded-full bg-accent-soft px-4 text-[13px] font-bold text-accent transition hover:brightness-125 active:scale-[0.97] disabled:opacity-50"
              >
                Save notes
              </button>
              {notesSaved && !pending ? <span className="text-xs text-ok">Saved</span> : null}
            </div>
          </div>

          <button
            type="button"
            disabled={pending}
            onClick={() => send({ intent: "remove" }, `Removed ${title} from your shelves`)}
            className="mt-4 block min-h-11 w-full border-t border-border pt-2 text-left text-[13px] font-semibold text-muted transition hover:text-danger"
          >
            Remove from my shelves
          </button>
        </>
      ) : (
        <p className="hint mt-3">Put the book on a shelf to keep your progress, a rating and notes for it.</p>
      )}
    </section>
  );
}
