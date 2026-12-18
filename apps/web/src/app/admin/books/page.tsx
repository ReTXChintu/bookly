import Link from "next/link";
import { Cover } from "@/components/BookCard";
import { NarrateForm } from "@/components/NarrateForm";
import { DEFAULT_VOICE, VOICES, audioStatus, listJobs, type AudioStatus } from "@/lib/audio";
import { listShelf, loadBook, searchBooks } from "@/lib/books";
import { linkedEdition } from "@/lib/free-editions";
import { booksWithManga } from "@/lib/manga";
import type { Book } from "@/lib/types";

const STATES: Record<AudioStatus["state"], { label: string; pill: string }> = {
  running: { label: "Narrating", pill: "pill-accent" },
  queued: { label: "In the queue", pill: "" },
  paused: { label: "Paused", pill: "" },
  failed: { label: "Stopped", pill: "pill-fail" },
  done: { label: "Narrated", pill: "pill-ok" },
  cancelled: { label: "Cancelled", pill: "" },
  none: { label: "None", pill: "" },
};

const manageHref = (id: string) => `/admin/books/${encodeURIComponent(id)}`;

function BookCell({ book }: { book: Pick<Book, "id" | "title" | "authors" | "coverUrl"> }) {
  return (
    <Link href={manageHref(book.id)} className="flex min-w-0 items-center gap-3">
      <Cover book={book} size="sm" className="w-10 shrink-0" />
      <span className="flex min-w-0 flex-col">
        <span className="truncate font-semibold hover:underline">{book.title}</span>
        <span className="truncate text-[13px] text-muted">{book.authors.join(", ") || "Unknown author"}</span>
      </span>
    </Link>
  );
}

/** Found by the admin search: opens the book's admin page, where its EPUB or volume is uploaded. */
async function SearchHits({ query }: { query: string }) {
  const { books, notices } = await searchBooks(query);
  return (
    <div className="flex flex-col gap-2">
      {notices.map((notice) => (
        <p key={notice} className="notice notice-danger" role="status">{notice}</p>
      ))}
      {books.length === 0 ? (
        <p className="hint">No books found for “{query}”.</p>
      ) : (
        <ul className="flex flex-col">
          {books.slice(0, 12).map((book) => (
            <li key={book.id} className="flex items-center gap-3 border-t border-border py-2.5 first:border-t-0">
              <div className="min-w-0 flex-1">
                <BookCell book={book} />
              </div>
              {book.ebookAccess === "public" ? <span className="pill pill-ok shrink-0 max-sm:hidden">Free edition</span> : null}
              <Link href={manageHref(book.id)} className="btn shrink-0">Manage</Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default async function AdminBooksPage({ searchParams }: PageProps<"/admin/books">) {
  const { q } = await searchParams;
  const query = typeof q === "string" ? q.trim() : "";

  const shelf = listShelf();
  const jobs = listJobs();
  const manga = booksWithManga();

  // Every book on a shelf, plus any with audio, an EPUB or a volume that has left the shelves.
  const books = new Map<string, Book>(shelf.map((book) => [book.id, book]));
  const others = [...new Set([...jobs.map((job) => job.bookId), ...manga.keys()])].filter((id) => !books.has(id));
  for (const book of await Promise.all(others.map((id) => loadBook(id).catch(() => undefined)))) {
    if (book) books.set(book.id, book);
  }
  const rows = [...books.values()]
    .map((book) => ({ book, status: jobs.find((job) => job.bookId === book.id) ?? audioStatus(book.id), free: linkedEdition(book.id), manga: manga.get(book.id) }))
    .sort((a, b) => a.book.title.localeCompare(b.book.title));

  const narratable = rows
    .filter((row) => shelf.some((book) => book.id === row.book.id))
    .map(({ book, status }) => ({
      id: book.id,
      title: book.title,
      author: book.authors.join(", "),
      hasEpub: status.hasEpub,
      busy: status.state === "queued" || status.state === "running",
    }));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1.5">
        <h1 className="title-screen">Books</h1>
        <p className="text-[15px] text-muted">Upload EPUBs to narrate and manga or comic volumes to read. Choose a book to manage everything for it.</p>
      </div>

      <div className="grid items-stretch gap-5 [grid-template-columns:repeat(auto-fit,minmax(min(520px,100%),1fr))]">
        <section id="narrate" className="panel flex min-w-0 scroll-mt-4 flex-col gap-4">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 className="title-card">Upload an EPUB and narrate it</h2>
            <Link href="/admin/narration#voices" className="link text-sm">Hear the voices</Link>
          </div>
          <NarrateForm books={narratable} voices={VOICES.map(({ id, label }) => ({ id, label }))} defaultVoice={DEFAULT_VOICE} />
        </section>

        <section className="panel flex min-w-0 flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h2 className="title-card">Find any book</h2>
            <p className="hint">For a book that is not on your shelves: find it, then upload its EPUB or a manga volume on its page.</p>
          </div>
          <form action="/admin/books" role="search" className="flex gap-2.5">
            <label htmlFor="admin-search" className="sr-only">Title, author or ISBN</label>
            <input id="admin-search" type="search" name="q" defaultValue={query} required placeholder="Title, author or ISBN" className="field flex-1" />
            <button type="submit" className="btn btn-lg">Search</button>
          </form>
          {query ? <SearchHits query={query} /> : null}
        </section>
      </div>

      <section className="panel flex flex-col gap-3.5">
        <div className="flex flex-wrap items-baseline gap-x-3">
          <h2 className="title-card">Your books</h2>
          <span className="text-sm text-muted">{rows.length}</span>
        </div>
        {rows.length === 0 ? (
          <p className="hint">No books yet. Put one on a shelf, or find it above.</p>
        ) : (
          // relative: keeps the hidden "Action" label inside the scrolling box on a phone.
          <div className="relative overflow-x-auto">
            <table className="table-card min-w-[760px]">
              <thead>
                <tr>
                  <th scope="col" className="w-[38%] bg-background">Book</th>
                  <th scope="col" className="w-[18%] bg-background">EPUB</th>
                  <th scope="col" className="w-[18%] bg-background">Audiobook</th>
                  <th scope="col" className="w-[14%] bg-background">Manga</th>
                  <th scope="col" className="w-[12%] bg-background text-right!">
                    <span className="sr-only">Action</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ book, status, free, manga: direction }) => {
                  const state = STATES[status.state === "none" && status.tracksReady ? "done" : status.state];
                  return (
                    <tr key={book.id}>
                      <th scope="row" className="font-normal">
                        <BookCell book={book} />
                      </th>
                      <td className="text-sm">
                        {status.hasEpub ? "Uploaded" : free ? <span className="text-muted">Free edition linked</span> : <span className="text-muted">None</span>}
                      </td>
                      <td>
                        <span className={`pill ${state.pill}`}>
                          {state.label}
                          {status.state === "running" ? ` ${status.percent}%` : ""}
                        </span>
                      </td>
                      <td className="text-sm">
                        {direction ? (direction === "rtl" ? "Manga" : "Comic") : <span className="text-muted">None</span>}
                      </td>
                      <td className="text-right!">
                        <Link href={manageHref(book.id)} className="btn btn-inset px-3.5 text-sm" aria-label={`Manage ${book.title}`}>
                          Manage
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
