import { Icon } from "@/components/Icon";

// The row of book spines along the bottom of the brand side: [width, height, colour].
const SPINES: [number, number, string][] = [
  [34, 168, "#3d5246"],
  [24, 144, "#b5622e"],
  [40, 188, "#2f3e57"],
  [26, 156, "#cfc4a6"],
  [32, 176, "#6b2f3a"],
  [22, 136, "#8fa3a8"],
  [36, 182, "#7a2a1c"],
  [28, 150, "#c9b458"],
  [30, 170, "#27495a"],
  [24, 140, "#d8b98a"],
  [38, 190, "#23302b"],
  [26, 160, "#7d6a8a"],
];

const POINTS = [
  ["Ratings side by side", "From Google Books and Open Library, with the most-rated one up front."],
  ["A digest of the reviews", "What readers praise, what they criticise, who it is for."],
  ["Read-along audiobooks", "A natural voice, with the page following every sentence."],
];

/**
 * The shared frame for the sign-in and first-run screens: the brand on a dark
 * side that stays dark in both themes, the form on the other side.
 */
export function AuthScreen({ title, intro, children }: { title: string; intro: string; children: React.ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-1 flex-wrap">
      <section className="flex min-w-0 flex-[3_1_520px] flex-col justify-between gap-7 bg-[#14120f] px-4 pt-6 text-[#ece7de] md:gap-10 md:px-8 md:pt-10">
        <div className="flex items-center gap-2 font-reading text-2xl font-semibold">
          <Icon name="logo" size={26} className="text-[#e0935f]" />
          Bookly
        </div>
        <div className="flex flex-col gap-7">
          <p className="font-reading text-[32px] leading-[1.1] font-medium text-balance md:text-[52px]">
            Find a book, see what readers think of it, and have it read to you.
          </p>
          <div className="hidden gap-x-8 gap-y-4 text-[15px] leading-normal text-[#a39a8b] sm:grid sm:[grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr))]">
            {POINTS.map(([head, text]) => (
              <span key={head}>
                <span className="block font-semibold text-[#ece7de]">{head}</span>
                {text}
              </span>
            ))}
          </div>
        </div>
        <div aria-hidden="true" className="flex h-[88px] items-end gap-1.5 overflow-hidden md:h-[200px]">
          {SPINES.map(([width, height, colour], i) => (
            <span
              key={i}
              className="flex-none rounded-t-[3px]"
              style={{ width, height, background: colour, border: colour === "#23302b" ? "1px solid #38332b" : undefined }}
            />
          ))}
          <span className="ml-1.5 h-[150px] w-[30px] flex-none origin-bottom-left rotate-[8deg] rounded-t-[3px] bg-[#e0935f]" />
        </div>
      </section>

      <section className="flex min-w-0 flex-[2_1_400px] flex-col justify-center gap-8 bg-surface px-4 py-10 md:px-8 md:py-12">
        <div className="flex flex-col gap-2">
          <h1 className="font-reading text-4xl leading-[1.1] font-medium">{title}</h1>
          <p className="text-[15px] leading-normal text-muted">{intro}</p>
        </div>
        {children}
      </section>
    </main>
  );
}
