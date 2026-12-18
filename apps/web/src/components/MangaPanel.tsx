import Link from "next/link";
import { plural } from "@/components/format";
import { Glyph } from "@/components/reader/Glyph";
import type { MangaVolume } from "@/lib/manga";

function megabytes(bytes: number): string {
  const mb = bytes / 1024 / 1024;
  return mb >= 10 ? `${Math.round(mb)} MB` : `${mb.toFixed(1)} MB`;
}

/** The Manga card on a book's page, beside the Audiobook card: the way into the reader. Volumes are uploaded in Admin. */
export function MangaPanel({ bookId, volume }: { bookId: string; volume?: MangaVolume }) {
  if (!volume) return null;
  const kind = volume.direction === "ltr" ? "Comic" : "Manga";
  const count = volume.pages.length;
  const started = Boolean(volume.pageAt);
  const percent = started ? Math.round((volume.page / count) * 100) : 0;

  return (
    <section id="manga" aria-labelledby="manga-heading" className="scroll-mt-4 rounded-[20px] border border-[rgba(245,181,68,0.25)] bg-surface p-[22px]">
      <div className="flex items-center gap-3">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-[14px] bg-accent-soft text-accent">
          <Glyph name="pages" size={22} />
        </span>
        <div className="min-w-0">
          <h2 id="manga-heading" className="font-display text-[22px] font-semibold">{kind}</h2>
          <p className="mt-0.5 truncate text-[13px] text-body">
            {volume.direction === "rtl" ? "Right to left" : "Left to right"} · {volume.format.toUpperCase()} · {plural(count, "page")} · {megabytes(volume.bytes)}
          </p>
        </div>
      </div>
      <Link
        href={`/read/${encodeURIComponent(bookId)}`}
        className="mt-4 flex min-h-[50px] w-full items-center justify-center gap-2.5 rounded-[14px] bg-accent text-[15px] font-extrabold text-accent-contrast transition hover:brightness-110 active:scale-[0.97]"
      >
        <Glyph name="pages" size={18} />
        {started ? `Read · page ${volume.page}` : "Start reading"}
      </Link>
      <div className="mt-3.5 flex flex-col gap-2">
        <div className="flex justify-between gap-3 text-[13px] text-muted tabular-nums">
          <span>{started ? `Page ${volume.page} of ${count}` : `${plural(count, "page")}, not opened yet`}</span>
          {started ? <span className="shrink-0">{percent}%</span> : null}
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-track" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label="Pages read">
          <div className="grow h-full rounded-full bg-accent" style={{ width: `${percent}%` }} />
        </div>
      </div>
    </section>
  );
}
