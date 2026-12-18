"use client";

import dynamic from "next/dynamic";

/**
 * The manga reader reads the screen's shape (one page or two) and its page colour from this
 * browser before its first render, so it is only ever rendered in the browser.
 */
export const MangaReaderLoader = dynamic(() => import("./MangaReader"), {
  ssr: false,
  loading: () => <p className="flex flex-1 items-center justify-center py-16 text-[15px] text-muted">Opening the volume…</p>,
});
