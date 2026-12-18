import { narrationAction } from "@/app/actions";
import { SubmitButton } from "@/components/SubmitButton";
import { findUploads } from "@/lib/archive-uploads";
import { DEFAULT_VOICE, VOICES } from "@/lib/audio";
import { findFreeEdition } from "@/lib/free-editions";
import type { Book } from "@/lib/types";

const LANGUAGES: Record<string, string> = { en: "English", eng: "English", english: "English", hin: "Hindi", hindi: "Hindi" };

function megabytes(bytes: number): string {
  const mb = bytes / 1024 / 1024;
  return mb >= 10 ? `${Math.round(mb)} MB` : `${mb.toFixed(1)} MB`;
}

/**
 * In Admin, on the page of a book with no free edition: the EPUBs Internet Archive members uploaded
 * for it, the best match chosen. Narrating one downloads it to the server and queues it.
 */
export async function ArchiveUploads({ book }: { book: Book }) {
  if (await findFreeEdition(book).catch(() => undefined)) return null;
  const uploads = await findUploads(book).catch(() => undefined);

  return (
    <section id="archive" aria-label="Internet Archive uploads" className="panel flex scroll-mt-4 flex-col gap-3">
      <h2 className="title-card">Internet Archive uploads</h2>
      {uploads === undefined ? (
        <p className="hint">Internet Archive could not be searched just now. Reload the page to try again.</p>
      ) : uploads.length === 0 ? (
        <p className="hint">No Internet Archive member has uploaded a downloadable EPUB of this book.</p>
      ) : (
        <form action={narrationAction} className="flex flex-col gap-3">
          <input type="hidden" name="bookId" value={book.id} />
          <input type="hidden" name="intent" value="narrate-archive" />
          <p className="hint">
            EPUBs that Internet Archive members uploaded. This book is still under copyright, so these copies are usually not licensed. The best
            match is chosen; check it is the right book and language before you narrate it.
          </p>
          <fieldset className="flex flex-col gap-2">
            <legend className="sr-only">Copy to narrate</legend>
            {uploads.map((upload, i) => {
              const language = upload.language ? (LANGUAGES[upload.language.toLowerCase()] ?? upload.language) : undefined;
              return (
                <label
                  key={upload.id}
                  className="flex items-start gap-3 rounded-[14px] border border-control bg-background px-3.5 py-3 transition has-[:checked]:border-accent has-[:checked]:bg-accent-soft has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent"
                >
                  <input type="radio" name="item" value={upload.id} defaultChecked={i === 0} className="mt-1 h-4 w-4 shrink-0 accent-[var(--accent)]" />
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-[15px] font-semibold break-words">
                      {upload.title}
                      {i === 0 ? <span className="pill pill-accent ml-2 align-middle text-xs">Best match</span> : null}
                    </span>
                    <span className="text-[13px] text-muted">
                      {[
                        upload.creator,
                        language,
                        upload.fromScans ? "text read from page scans" : "EPUB as uploaded",
                        `${megabytes(upload.bytes)} download`,
                        `${upload.downloads.toLocaleString("en")} downloads`,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                    <a href={upload.pageUrl} target="_blank" rel="noreferrer" className="link self-start text-[13px]">
                      Open on Internet Archive
                    </a>
                  </span>
                </label>
              );
            })}
          </fieldset>
          <div className="flex flex-wrap items-center gap-2">
            <label className="sr-only" htmlFor="archive-voice">Voice</label>
            <select id="archive-voice" name="model" defaultValue={DEFAULT_VOICE} className="field h-11 w-auto">
              {VOICES.map((v) => (
                <option key={v.id} value={v.id}>{v.label}</option>
              ))}
            </select>
            <SubmitButton className="btn btn-primary" pendingLabel="Fetching the EPUB…">Narrate it</SubmitButton>
          </div>
          <p className="hint">
            The EPUB is downloaded to your server, where only its text is kept, and joins the queue on the Narration page.
          </p>
        </form>
      )}
    </section>
  );
}
