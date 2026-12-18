"use client";

import dynamic from "next/dynamic";

/**
 * The player reads its settings (page colour, text size) from this browser
 * before its first render, so it is only ever rendered in the browser.
 */
export const PlayerLoader = dynamic(() => import("./Player"), {
  ssr: false,
  loading: () => (
    <div aria-busy="true" className="flex flex-wrap gap-9 px-4 pt-16 pb-10 md:px-8">
      <div className="sk mx-auto aspect-[2/3] w-[min(300px,58vw)] rounded-[10px]" />
      <div className="sk h-[60vh] min-w-0 flex-[2_1_480px] rounded-[20px]" />
    </div>
  ),
});
