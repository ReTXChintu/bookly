"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { usePlayer } from "@/components/reader/AudioProvider";
import { Equalizer, Glyph } from "@/components/reader/Glyph";

function clock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

export type LastListened = { bookId: string; title: string; chapter: string; coverUrl?: string };

/**
 * The pill in the header: what was listened to last ("Carry on listening"), or, once something
 * plays, what is playing now, with the bars moving while it plays.
 */
export function ListeningPill({ last }: { last?: LastListened }) {
  const { book, track, playing, started } = usePlayer();
  const live = started && book && track;
  const target = live ? { bookId: book.bookId, title: book.title, chapter: track.title, coverUrl: book.coverUrl } : last;
  if (!target) return null;
  const label = live ? (playing ? "Now playing" : "Paused") : "Carry on listening";
  return (
    <Link
      href={`/listen/${encodeURIComponent(target.bookId)}`}
      aria-label={`${live ? "Open the player" : "Carry on listening"}: ${target.title}, ${target.chapter}`}
      className="flex min-h-[46px] min-w-0 items-center gap-3 rounded-full border border-[rgba(169,155,255,0.35)] bg-[rgba(169,155,255,0.10)] py-1.5 pr-[18px] pl-2 transition hover:border-violet hover:brightness-125 active:scale-[0.97]"
    >
      {target.coverUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={target.coverUrl} alt="" className="h-[38px] w-[26px] shrink-0 rounded-[5px] object-cover" />
      ) : null}
      <Equalizer on={Boolean(live && playing)} />
      <span className="flex min-w-0 flex-col leading-[1.25]">
        <span className="text-[11px] font-extrabold tracking-[0.14em] text-violet uppercase">{label}</span>
        <span className="truncate text-[13px] font-semibold text-foreground">
          {target.title} · {target.chapter}
        </span>
      </span>
    </Link>
  );
}

/**
 * The bar at the bottom once narration has started: the book, the chapter, the time, back 15
 * seconds and play or pause. Open the player from it. Hidden on the wide player page, which has
 * its own controls; on a phone the player page keeps it, so the controls stay in reach.
 */
export function MiniPlayer() {
  const { book, track, playing, started, position, toggle, skip, close } = usePlayer();
  const path = usePathname();
  const show = Boolean(started && book && track);
  const onPlayer = show && path === `/listen/${encodeURIComponent(book!.bookId)}`;

  useEffect(() => {
    document.documentElement.style.setProperty("--mini-offset", show ? "96px" : "0px");
    return () => {
      document.documentElement.style.setProperty("--mini-offset", "0px");
    };
  }, [show]);

  if (!show || !book || !track) return null;
  const percent = track.seconds ? Math.min(100, (position / track.seconds) * 100) : 0;
  return (
    <>
      <div aria-hidden="true" className={`h-24 shrink-0 ${onPlayer ? "lg:hidden" : ""}`} />
      <div
        role="region"
        aria-label="Now playing"
        className={`fixed right-4 bottom-4 left-4 z-40 overflow-hidden rounded-[20px] border border-[rgba(169,155,255,0.25)] bg-[rgba(18,20,34,0.94)] shadow-[0_24px_60px_-20px_rgba(0,0,0,.85)] backdrop-blur-[14px] md:right-6 md:left-6 ${onPlayer ? "lg:hidden" : ""}`}
        style={{ animation: "toast-in .5s cubic-bezier(.2,.8,.2,1) backwards" }}
      >
        <div aria-hidden="true" className="absolute top-0 left-0 h-[3px] bg-violet transition-[width] duration-500" style={{ width: `${percent}%` }} />
        <div className="flex items-center gap-3 px-3.5 py-2.5">
          <Link
            href={`/listen/${encodeURIComponent(book.bookId)}`}
            aria-label={`Open the player: ${book.title}, ${track.title}`}
            className="flex min-w-0 flex-1 items-center gap-3"
          >
            {book.coverUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={book.coverUrl} alt="" className="h-[60px] w-10 shrink-0 rounded-md object-cover" />
            ) : null}
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="truncate text-sm font-bold text-foreground">
                {book.title} · {track.title}
              </span>
              <span className="truncate text-xs text-muted tabular-nums">
                {book.voice ? `Read by ${book.voice} · ` : ""}
                {clock(position)} / {clock(track.seconds)}
              </span>
            </span>
            <Equalizer on={playing} className="ml-1.5 max-sm:hidden" />
          </Link>
          <button
            type="button"
            onClick={() => skip(-15)}
            aria-label="Back 15 seconds"
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-surface-2 text-foreground transition hover:brightness-125 active:scale-[0.97] max-sm:hidden"
          >
            <Glyph name="back15" size={20} />
          </button>
          <button
            type="button"
            onClick={toggle}
            aria-label={playing ? "Pause" : "Play"}
            className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-violet text-violet-contrast transition hover:brightness-110 active:scale-[0.97]"
          >
            <Glyph name={playing ? "pause" : "play"} size={20} />
          </button>
          <button
            type="button"
            onClick={() => skip(30)}
            aria-label="Forward 30 seconds"
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-surface-2 text-foreground transition hover:brightness-125 active:scale-[0.97] max-sm:hidden"
          >
            <Glyph name="fwd30" size={20} />
          </button>
          <button
            type="button"
            onClick={close}
            aria-label="Stop and close the player"
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-muted transition hover:bg-surface-2 hover:text-foreground"
          >
            <Glyph name="close" size={18} />
          </button>
        </div>
      </div>
    </>
  );
}
