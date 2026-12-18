import Link from "next/link";
import { narrationAction } from "@/app/actions";
import { SubmitButton } from "@/components/SubmitButton";
import { DEFAULT_VOICE, VOICES } from "@/lib/audio";
import { findFreeEdition } from "@/lib/free-editions";
import type { Book } from "@/lib/types";

/**
 * In Admin, on a public-domain book's page: its free edition, linked automatically, and a button to narrate
 * it. Looked up once (a second or two, inside Suspense) and kept; lend-only books show nothing.
 */
export async function FreeEditionOffer({ book }: { book: Book }) {
  const edition = await findFreeEdition(book).catch(() => undefined);
  if (!edition) return null;
  return (
    <section className="panel flex flex-col gap-3" aria-label="Free edition">
      <h2 className="title-card">Free edition</h2>
      <p className="text-[15px] leading-normal text-body">
        This book is in the public domain. A free EPUB from{" "}
        <a href={edition.pageUrl} target="_blank" rel="noreferrer" className="link">
          {edition.label}
        </a>{" "}
        is linked to it{edition.clean ? "" : "; its text was read from page scans, so the narration may stumble now and then"}.
      </p>
      <form action={narrationAction} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="bookId" value={book.id} />
        <input type="hidden" name="intent" value="narrate-free" />
        <label className="sr-only" htmlFor="free-voice">Voice</label>
        <select id="free-voice" name="model" defaultValue={DEFAULT_VOICE} className="field h-11 w-auto">
          {VOICES.map((v) => (
            <option key={v.id} value={v.id}>{v.label}</option>
          ))}
        </select>
        <SubmitButton className="btn btn-primary" pendingLabel="Fetching the EPUB…">Narrate it</SubmitButton>
      </form>
      <p className="hint">
        It joins the queue on the <Link href="/admin/narration" className="link">Narration</Link> page, where you can reorder, pause or cancel it.
      </p>
    </section>
  );
}
