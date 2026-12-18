"use client";

import Link from "next/link";
import { usePlayer, type PlayerTrack } from "@/components/reader/AudioProvider";
import { Equalizer } from "@/components/reader/Glyph";

function clock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}` : `${m}:${String(s % 60).padStart(2, "0")}`;
}

/** The audiobook's chapters on the book page; the one playing (or listened to last) is marked. Each opens the player there. */
export function AudioChapters({ bookId, tracks, last }: { bookId: string; tracks: Pick<PlayerTrack, "index" | "title" | "seconds">[]; last?: number }) {
  const player = usePlayer();
  const here = player.book?.bookId === bookId && player.started;
  const current = here ? player.track?.index : last;
  return (
    <ol aria-label="Chapters" className="thin-scroll mt-4 max-h-[380px] overflow-y-auto pr-1">
      {tracks.map((track, i) => {
        const on = track.index === current;
        return (
          <li key={track.index}>
            <Link
              href={`/listen/${encodeURIComponent(bookId)}?track=${track.index}`}
              aria-current={on ? "true" : undefined}
              className={`flex min-h-[46px] w-full items-center gap-3 rounded-xl px-2.5 py-1.5 text-left transition hover:bg-surface-2 ${on ? "bg-violet-soft" : ""}`}
            >
              <span className="w-6 text-xs font-bold text-muted tabular-nums">{i + 1}</span>
              <span className={`min-w-0 flex-1 truncate text-sm ${on ? "font-bold text-violet" : "font-semibold text-foreground"}`}>{track.title}</span>
              {on && here ? <Equalizer on={player.playing} height={12} /> : null}
              <span className="text-xs text-muted tabular-nums">{clock(track.seconds)}</span>
              <span className={`text-[11px] font-extrabold tracking-[0.06em] uppercase ${on ? "text-violet" : "text-muted"}`}>{on ? (here ? "Now" : "Last") : "Play"}</span>
            </Link>
          </li>
        );
      })}
    </ol>
  );
}
