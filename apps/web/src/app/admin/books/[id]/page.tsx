import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArchiveUploads } from "@/components/ArchiveUploads";
import { AudioAdminPanel } from "@/components/AudioAdminPanel";
import { Cover } from "@/components/BookCard";
import { FreeEditionOffer } from "@/components/FreeEditionOffer";
import { Icon } from "@/components/Icon";
import { MangaAdminPanel } from "@/components/MangaAdminPanel";
import { audioStatus } from "@/lib/audio";
import { getShelfEntry, loadBook } from "@/lib/books";
import { getVolume } from "@/lib/manga";

/** Everything Admin does for one book: its EPUB and narration, its free edition or Internet Archive uploads, its manga volume. */
export default async function AdminBookPage({ params, searchParams }: PageProps<"/admin/books/[id]">) {
  const { id } = await params;
  const { audio, manga } = await searchParams;
  const book = await loadBook(decodeURIComponent(id));
  if (!book) notFound();
  const status = audioStatus(book.id);
  const shelf = getShelfEntry(book.id);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <Link href="/admin/books" className="flex min-h-8 items-center gap-1.5 self-start text-sm font-semibold text-muted hover:text-foreground">
          <Icon name="back" size={16} />
          Books
        </Link>
        <div className="flex items-center gap-4">
          <Cover book={book} size="sm" className="w-16 shrink-0" />
          <div className="flex min-w-0 flex-col gap-1">
            <h1 className="font-reading text-[28px] leading-[1.1] font-medium md:text-[34px]">{book.title}</h1>
            <span className="text-[15px] text-muted">
              {book.authors.join(", ") || "Unknown author"}
              {shelf ? "" : " · not on your shelves"}
            </span>
            <Link href={`/book/${encodeURIComponent(book.id)}`} className="link self-start text-sm">Open in Bookly</Link>
          </div>
        </div>
      </div>

      <div className="grid items-start gap-5 [grid-template-columns:repeat(auto-fit,minmax(min(400px,100%),1fr))]">
        <div className="flex min-w-0 flex-col gap-5">
          <AudioAdminPanel bookId={book.id} status={status} message={typeof audio === "string" ? audio : undefined} />
          {status.state === "none" || status.state === "cancelled" ? (
            <>
              <Suspense fallback={null}>
                <FreeEditionOffer book={book} />
              </Suspense>
              <Suspense fallback={<p className="hint">Looking for this book on Internet Archive…</p>}>
                <ArchiveUploads book={book} />
              </Suspense>
            </>
          ) : null}
        </div>
        <MangaAdminPanel bookId={book.id} volume={getVolume(book.id)} message={typeof manga === "string" ? manga : undefined} />
      </div>
    </div>
  );
}
