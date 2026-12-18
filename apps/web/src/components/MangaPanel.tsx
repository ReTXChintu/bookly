import Link from "next/link";
import { Icon } from "@/components/Icon";
import { plural } from "@/components/format";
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
    <section id="manga" className="panel flex scroll-mt-4 flex-col gap-4">
      <h2 className="title-card">{kind}</h2>
      <div className="flex items-center gap-3">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-surface-2 text-accent">
          <Icon name="pages" size={22} />
        </span>
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="text-[15px] font-semibold">{volume.direction === "rtl" ? "Reads right to left" : "Reads left to right"}</span>
          <span className="truncate text-[13px] text-muted">
            {volume.format.toUpperCase()} · {plural(count, "page")} · {megabytes(volume.bytes)}
          </span>
        </div>
      </div>

      <Link href={`/read/${bookId}`} className="btn btn-primary h-[52px] gap-2.5 rounded-[14px] text-base">
        <Icon name="pages" size={20} />
        {started ? "Read" : "Start reading"}
      </Link>

      <div className="flex flex-col gap-2">
        <div className="flex justify-between gap-3 text-[13px] text-muted tabular-nums">
          <span>{started ? `Page ${volume.page} of ${count}` : `${plural(count, "page")}, not opened yet`}</span>
          {started ? <span className="shrink-0">{percent}%</span> : null}
        </div>
        <div className="bar" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label="Pages read">
          <div style={{ width: `${percent}%` }} />
        </div>
      </div>
    </section>
  );
}
