"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";

type Times = Record<string, { t: number; d: number }>;
type Player = {
  playing: string | null;
  times: Times;
  /** Play `src` under `key`, pausing whatever else plays; pressing again pauses it. */
  toggle: (key: string, src: string) => void;
  stopAll: () => void;
  failed: string | null;
};

const PlayerContext = createContext<Player | null>(null);

/** One audio player for the whole studio: voice samples and narrated chapters. Only one plays at a time. */
export function PlayerProvider({ children }: { children: React.ReactNode }) {
  const els = useRef(new Map<string, HTMLAudioElement>());
  const [playing, setPlaying] = useState<string | null>(null);
  const [times, setTimes] = useState<Times>({});
  const [failed, setFailed] = useState<string | null>(null);
  const path = usePathname();

  const stopAll = useCallback(() => {
    for (const el of els.current.values()) if (!el.paused) el.pause();
    setPlaying(null);
  }, []);

  const toggle = useCallback((key: string, src: string) => {
    let el = els.current.get(key);
    if (!el) {
      el = new Audio(src);
      el.preload = "metadata";
      const audio = el;
      const note = () => setTimes((all) => ({ ...all, [key]: { t: audio.currentTime || 0, d: Number.isFinite(audio.duration) ? audio.duration : 0 } }));
      audio.addEventListener("timeupdate", note);
      audio.addEventListener("loadedmetadata", note);
      audio.addEventListener("ended", () => {
        note();
        setPlaying((p) => (p === key ? null : p));
      });
      audio.addEventListener("pause", () => setPlaying((p) => (p === key && audio.paused ? null : p)));
      els.current.set(key, audio);
    }
    if (!el.paused) {
      el.pause();
      setPlaying(null);
      return;
    }
    for (const [k, other] of els.current) if (k !== key && !other.paused) other.pause();
    if (el.ended) el.currentTime = 0;
    setFailed(null);
    el.play().catch(() => {
      setPlaying((p) => (p === key ? null : p));
      setFailed(key);
    });
    setPlaying(key);
  }, []);

  // Changing tabs stops the sound, as leaving a room would.
  // (The pause events then clear what is marked as playing.)
  useEffect(() => {
    for (const el of els.current.values()) if (!el.paused) el.pause();
  }, [path]);

  useEffect(() => {
    const all = els.current;
    return () => {
      for (const el of all.values()) el.pause();
    };
  }, []);

  const value = useMemo(() => ({ playing, times, toggle, stopAll, failed }), [playing, times, toggle, stopAll, failed]);
  return <PlayerContext.Provider value={value}>{children}</PlayerContext.Provider>;
}

export function usePlayer(): Player {
  const player = useContext(PlayerContext);
  if (!player) throw new Error("usePlayer outside PlayerProvider");
  return player;
}

/** Progress of one sound, for its bar and time label. */
export function playInfo(player: Player, key: string, fallbackSeconds: number) {
  const at = player.times[key];
  const d = at?.d || fallbackSeconds;
  const isPlaying = player.playing === key;
  const t = at?.t ?? 0;
  return { isPlaying, pct: d ? Math.min(100, (t / d) * 100) : 0, t, d };
}
