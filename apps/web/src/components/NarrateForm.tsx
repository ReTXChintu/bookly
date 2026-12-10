"use client";

import Link from "next/link";
import { useState } from "react";
import { audioAction } from "@/app/actions";
import { Icon } from "@/components/Icon";
import { SubmitButton } from "@/components/SubmitButton";

export type NarrateBook = { id: string; title: string; author: string; hasEpub: boolean; busy: boolean };
export type NarrateVoice = { id: string; label: string };

/**
 * Admin's "Narrate a book": choose a book from the shelves, give its EPUB (or
 * reuse the one already uploaded) and pick the voice.
 */
export function NarrateForm({ books, voices, defaultVoice }: { books: NarrateBook[]; voices: NarrateVoice[]; defaultVoice: string }) {
  const [bookId, setBookId] = useState(books[0]?.id ?? "");
  const [fileName, setFileName] = useState<string>();
  const book = books.find((b) => b.id === bookId);

  if (!book) {
    return (
      <p className="rounded-[14px] bg-surface-2 px-[18px] py-4 text-[15px] leading-normal text-body">
        Put a book on a shelf first: <Link href="/search" className="link">find a book</Link>, then come back here or upload its EPUB on the
        book’s own page.
      </p>
    );
  }

  // With a new file the EPUB is sent to the upload address; without one the stored EPUB is narrated again.
  const upload = Boolean(fileName) || !book.hasEpub;
  const target = upload
    ? ({ action: `/api/books/${book.id}/epub`, method: "post", encType: "multipart/form-data" } as const)
    : { action: audioAction };

  return (
    <form {...target} className="flex flex-1 flex-col gap-4">
      {upload ? null : (
        <>
          <input type="hidden" name="bookId" value={book.id} />
          <input type="hidden" name="intent" value="renarrate" />
        </>
      )}

      <div className="flex flex-col gap-2">
        <label htmlFor="narrate-book" className="label">Book</label>
        <div className="flex flex-wrap gap-2.5">
          <select id="narrate-book" value={bookId} onChange={(event) => setBookId(event.target.value)} className="field flex-[1_1_260px]">
            {books.map((b) => (
              <option key={b.id} value={b.id}>
                {b.title}
                {b.author ? `, ${b.author}` : ""}
                {b.busy ? " (being narrated)" : b.hasEpub ? " (EPUB uploaded)" : ""}
              </option>
            ))}
          </select>
          <label className="btn btn-lg btn-inset relative max-w-full min-w-0 shrink border-dashed border-muted focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent">
            <Icon name="upload" size={18} />
            <span className="truncate">{fileName ?? (book.hasEpub ? "Upload another EPUB" : "Upload an EPUB")}</span>
            <input
              id="narrate-epub"
              name="epub"
              type="file"
              accept=".epub,application/epub+zip"
              required={!book.hasEpub}
              onChange={(event) => setFileName(event.target.files?.[0]?.name)}
              className="sr-only"
            />
          </label>
        </div>
        <span className="hint">
          {book.hasEpub
            ? "The EPUB already uploaded for this book is used unless you choose another file."
            : "Choose this book’s EPUB file. Copy-protected (DRM) files cannot be read."}
        </span>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="label mb-2">Voice</legend>
        <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(260px,100%),1fr))]">
          {voices.map((voice) => (
            <label
              key={voice.id}
              className="flex min-h-[60px] items-center gap-3 rounded-[14px] border border-control bg-background px-3.5 py-2 transition has-[:checked]:border-accent has-[:checked]:bg-accent-soft has-[:checked]:shadow-[inset_0_0_0_1px_var(--accent)] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent"
            >
              <input type="radio" name="model" value={voice.id} defaultChecked={voice.id === defaultVoice} className="peer sr-only" />
              <span
                aria-hidden="true"
                className="grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 border-muted peer-checked:border-accent peer-checked:[&>span]:bg-accent"
              >
                <span className="h-2.5 w-2.5 rounded-full" />
              </span>
              <span className="text-[15px] font-semibold">{voice.label}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-2.5">
        <SubmitButton className="btn btn-lg btn-primary" pendingLabel="Starting…" disabled={book.busy}>
          <Icon name="mic" size={18} />
          Start narration
        </SubmitButton>
        <span className="hint flex-[1_1_240px]">
          {book.busy
            ? "This book is being narrated now. Cancel it in the list below to start again."
            : "Narration runs on your narration computer, one book at a time. Any audio the book already has is replaced."}
        </span>
      </div>
    </form>
  );
}
