"use client";

import dynamic from "next/dynamic";

/**
 * The player reads its settings (page colour, text size) from this browser
 * before its first render, so it is only ever rendered in the browser.
 */
export const PlayerLoader = dynamic(() => import("./Player"), {
  ssr: false,
  loading: () => <p className="flex flex-1 items-center justify-center py-16 text-[15px] text-muted">Opening the book…</p>,
});
