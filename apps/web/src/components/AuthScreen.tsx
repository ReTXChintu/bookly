import type { CSSProperties } from "react";
import { Glyph } from "@/components/reader/Glyph";
import { StarField } from "@/components/reader/StarField";

// The row of book spines along the bottom of the night side: [width, height, colour].
const SPINES: [number, number, string][] = [
  [34, 168, "#304773"],
  [24, 144, "#b11003"],
  [40, 188, "#e5c897"],
  [26, 156, "#18564a"],
  [32, 176, "#522514"],
  [22, 136, "#51b1d1"],
  [36, 182, "#3e5893"],
  [28, 150, "#ea6c2e"],
  [30, 170, "#103036"],
  [24, 140, "#a9a797"],
  [38, 190, "#252a42"],
  [26, 160, "#8b4a35"],
];

const POINTS = [
  ["Ratings side by side", "Apple Books, Google Books, Open Library and more, with the highest up front."],
  ["A feed that never ends", "Picked from your shelves; thumbs up and down teach it your taste."],
  ["Read-along audiobooks", "A natural voice, with the page following every sentence."],
];

/** The shared frame for the sign-in and first-run screens: a desert night with the brand, the form beside it. */
export function AuthScreen({ title, intro, children }: { title: string; intro: string; children: React.ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-1 flex-wrap">
      <section className="relative flex min-w-0 flex-[3_1_520px] flex-col justify-between gap-7 overflow-hidden px-4 pt-6 md:gap-10 md:px-8 md:pt-10">
        <StarField />
        <div className="relative flex items-center gap-2.5">
          <Glyph name="mark" size={36} strokeWidth={1.6} className="text-accent" />
          <span className="font-display text-[27px] font-semibold tracking-[-0.02em]">Bookly</span>
        </div>
        <div className="relative flex flex-col gap-7">
          <p className="rise font-display text-[34px] leading-[1.05] font-semibold tracking-[-0.02em] text-balance md:text-[60px]">
            Find a book, see what readers think of it, and have it read to you.
          </p>
          <div className="hidden gap-x-8 gap-y-4 text-[15px] leading-normal text-body sm:grid sm:grid-cols-[repeat(auto-fit,minmax(min(200px,100%),1fr))]">
            {POINTS.map(([head, text], i) => (
              <span key={head} className="rise" style={{ "--i": i + 1 } as CSSProperties}>
                <span className="block font-bold text-foreground">{head}</span>
                {text}
              </span>
            ))}
          </div>
        </div>
        <div aria-hidden="true" className="relative flex h-[88px] items-end gap-1.5 overflow-hidden md:h-[200px]">
          {SPINES.map(([width, height, colour], i) => (
            <span key={i} className="rise flex-none rounded-t-[3px] border border-white/8" style={{ width, height, background: colour, "--i": i } as CSSProperties} />
          ))}
          <span className="ml-1.5 h-[150px] w-[30px] flex-none origin-bottom-left rotate-[8deg] rounded-t-[3px] bg-accent shadow-[0_0_40px_rgba(245,181,68,.45)]" />
        </div>
      </section>

      <section className="flex min-w-0 flex-[2_1_400px] flex-col justify-center gap-8 border-l border-border bg-surface px-4 py-10 md:px-8 md:py-12">
        <div className="flex flex-col gap-2">
          <h1 className="font-display text-[40px] leading-[1.05] font-semibold tracking-[-0.02em]">{title}</h1>
          <p className="text-[15px] leading-normal text-body">{intro}</p>
        </div>
        {children}
      </section>
    </main>
  );
}
