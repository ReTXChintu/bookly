import Link from "next/link";
import { notFound } from "next/navigation";
import { MangaReaderLoader } from "@/components/MangaReaderLoader";
import { loadBook } from "@/lib/books";
import { getVolume } from "@/lib/manga";

/** The manga and comics reader, full screen like the player. */
export default async function ReadPage({ params }: PageProps<"/read/[id]">) {
  const { id } = await params;
  const book = await loadBook(decodeURIComponent(id));
  if (!book) notFound();
  const volume = getVolume(book.id);

  if (!volume || volume.pages.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-5 py-16 text-center">
        <div className="flex flex-col gap-2">
          <h1 className="title-screen">No volume to read</h1>
          <p className="max-w-[46ch] text-[15px] leading-normal text-muted">Upload a CBZ, or an EPUB whose pages are pictures, on the book’s page.</p>
        </div>
        <Link href={`/book/${book.id}#manga`} className="btn">Back to the book</Link>
      </div>
    );
  }

  return (
    <MangaReaderLoader
      bookId={book.id}
      title={book.title}
      author={book.authors.join(", ")}
      sizes={volume.pages.map((page) => [page.w, page.h])}
      direction={volume.direction}
      start={volume.page}
      version={volume.version}
    />
  );
}
