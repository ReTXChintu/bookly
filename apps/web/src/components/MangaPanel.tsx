import Link from "next/link";
import { Icon } from "@/components/Icon";
import { SubmitButton } from "@/components/SubmitButton";
import { plural } from "@/components/format";
import { MAX_UPLOAD_BYTES, type MangaVolume } from "@/lib/manga";

const MAX_MB = Math.round(MAX_UPLOAD_BYTES / 1024 / 1024);

/** What the upload route reports back; the first two are good news. */
const MESSAGES: Record<string, string> = {
  saved: "Volume saved. Open it with Read.",
  removed: "The volume was removed.",
  missing: "Choose a CBZ or EPUB file first.",
  "too-big": `That file is larger than ${MAX_MB} MB.`,
  cbr: "That is a CBR (RAR) file, which cannot be opened here. Convert CBR to CBZ first.",
  cb7: "That is a CB7 (7-Zip) file, which cannot be opened here. Convert it to CBZ first.",
  pdf: "PDFs are not supported. Upload a CBZ, or an EPUB whose pages are pictures.",
  "not-archive": "That file is not a CBZ or an EPUB.",
  "no-pages": "No page pictures were found in that archive.",
  "text-epub": "That EPUB is a text book, not pages of pictures. Upload it on the Audiobook card to have it narrated.",
  drm: "That EPUB is copy-protected (DRM), so its pages cannot be read.",
  failed: "The upload could not be saved.",
};

function megabytes(bytes: number): string {
  const mb = bytes / 1024 / 1024;
  return mb >= 10 ? `${Math.round(mb)} MB` : `${mb.toFixed(1)} MB`;
}

function UploadForm({ bookId, volume }: { bookId: string; volume?: MangaVolume }) {
  return (
    <form action={`/api/books/${bookId}/manga`} method="post" encType="multipart/form-data" className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <label htmlFor="volume" className="label">
          {volume ? "Replace it with another volume" : "Upload a manga or comic volume to read it here"}
        </label>
        <input
          id="volume"
          name="volume"
          type="file"
          accept=".cbz,.zip,.epub,.cbr,application/zip,application/epub+zip,application/vnd.comicbook+zip"
          required
          className="field"
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="direction" className="label">Reading direction</label>
        <select id="direction" name="direction" defaultValue={volume?.direction ?? "rtl"} className="field">
          <option value="rtl">Right to left (manga)</option>
          <option value="ltr">Left to right (comics)</option>
        </select>
      </div>
      <SubmitButton className="btn btn-lg btn-primary self-start" pendingLabel="Uploading…">
        <Icon name="upload" size={18} />
        Upload volume
      </SubmitButton>
      <p className="hint">
        A CBZ, or an EPUB whose pages are pictures, up to {MAX_MB} MB. One volume per book, as a book here is one volume. CBR files: convert them
        to CBZ first.
      </p>
    </form>
  );
}

/** The Manga card on a book's page, beside the Audiobook card: the way into the reader, the upload and removal. */
export function MangaPanel({ bookId, volume, message }: { bookId: string; volume?: MangaVolume; message?: string }) {
  const kind = volume?.direction === "ltr" ? "Comic" : "Manga";
  const count = volume?.pages.length ?? 0;
  const started = Boolean(volume?.pageAt);
  const percent = volume && started ? Math.round((volume.page / count) * 100) : 0;
  const good = message === "saved" || message === "removed";

  return (
    <section id="manga" className="panel flex scroll-mt-4 flex-col gap-4">
      <h2 className="title-card">{volume ? kind : "Manga or comic"}</h2>
      {message && MESSAGES[message] ? (
        <p className={`notice ${good ? "" : "notice-danger"}`} role="status">{MESSAGES[message]}</p>
      ) : null}

      {volume ? (
        <>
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

          <details className="group border-t border-border pt-1">
            <summary className="link flex min-h-11 list-none items-center gap-1.5 text-sm [&::-webkit-details-marker]:hidden">
              Replace the volume
              <Icon name="down" size={16} className="transition group-open:rotate-180" />
            </summary>
            <div className="pt-2 pb-1">
              <UploadForm bookId={bookId} volume={volume} />
            </div>
          </details>

          <form action={`/api/books/${bookId}/manga`} method="post" encType="multipart/form-data" className="flex">
            <input type="hidden" name="intent" value="remove" />
            <SubmitButton className="btn btn-danger" pendingLabel="Removing…">
              <Icon name="trash" size={18} />
              Remove volume
            </SubmitButton>
          </form>
        </>
      ) : (
        <UploadForm bookId={bookId} />
      )}
    </section>
  );
}
