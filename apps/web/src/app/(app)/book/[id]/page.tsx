import Link from "next/link";
import { Suspense, type CSSProperties } from "react";
import { notFound } from "next/navigation";
import { shelfAction } from "@/app/actions";
import { AudioPanel } from "@/components/AudioPanel";
import { Cover } from "@/components/BookCard";
import { DigestPanel } from "@/components/DigestPanel";
import { MangaPanel } from "@/components/MangaPanel";
import { MyShelf } from "@/components/reader/MyShelf";
import { SubmitButton } from "@/components/SubmitButton";
import { CriticsSection, OpenLibraryCards, OpinionsPanel } from "@/components/OpinionsPanel";
import { SeriesLine, SeriesPanel } from "@/components/SeriesPanel";
import { SimilarBooks, SimilarBooksLoading } from "@/components/SimilarBooks";
import { SHELF_NAMES, SOURCE_NAMES, plural, ratingsOf } from "@/components/format";
import { CoverGlow } from "@/components/reader/CoverGlow";
import { Glyph } from "@/components/reader/Glyph";
import { score } from "@/components/reader/RatingLine";
import { VOICES, audioStatus } from "@/lib/audio";
import { getShelfEntry, loadBook } from "@/lib/books";
import { claudeConfigured, getDigest } from "@/lib/digest";
import { knownAccess } from "@/lib/free-editions";
import { getVolume } from "@/lib/manga";
import { loadOpinions } from "@/lib/opinions";
import { bestRating } from "@/lib/ratings";
import { plainText } from "@/lib/reader";

const rise = (i: number) => ({ "--i": i }) as CSSProperties;

export default async function BookPage({ params }: PageProps<"/book/[id]">) {
  const { id } = await params;
  const book = await loadBook(decodeURIComponent(id));
  if (!book) notFound();
  const shelf = getShelfEntry(book.id);
  const status = audioStatus(book.id);
  // Ratings and reviews from the free sources; on a first visit this fetches them, which takes a second or two.
  const opinions = await loadOpinions(book).catch(() => undefined);
  // Every source that rated the book, the one with the most votes first. Without a connection, what the catalogue gave.
  const ratings = opinions?.ratings.length
    ? opinions.ratings
    : ratingsOf(book).map((rating) => ({ ...rating, name: SOURCE_NAMES[rating.source], url: undefined as string | undefined, stars: undefined }));
  const best = bestRating(book, opinions ?? null);
  const hasAudio = status.tracksReady > 0;
  const volume = getVolume(book.id);
  const access = knownAccess(book.id);
  const voice = VOICES.find((v) => v.id === status.model)?.label.split(" ")[0];
  const openLibrary = ratings.find((rating) => rating.source === "openlibrary");
  const description = plainText(book.description) ? book.description!.replace(/<[^>]+>/g, " ").trim() : undefined;

  const meta = [book.published?.slice(0, 4), book.pageCount ? plural(book.pageCount, "page") : undefined].filter(Boolean).join(" · ");
  const facts = [
    access === "public" ? "Free edition: in the public domain, ready to narrate" : access ? "Free edition: none (in copyright)" : undefined,
    access === "borrowable" || access === "printdisabled" ? "Internet Archive: lend-only" : undefined,
    status.hasEpub ? "EPUB uploaded" : undefined,
    shelf?.owned ? "In your Play Books library" : undefined,
  ].filter(Boolean);

  return (
    <div className="screen flex flex-col">
      <section className="relative overflow-hidden border-b border-border px-4 pt-7 pb-10 md:px-8">
        <Link href="/" className="inline-flex min-h-11 items-center gap-2 rounded-full pr-3.5 pl-2 text-sm font-bold text-body transition hover:text-foreground">
          <Glyph name="left" size={20} />
          Shelves{shelf ? ` · ${SHELF_NAMES[shelf.status]}` : ""}
        </Link>
        <div className="mt-3.5 flex flex-wrap items-end gap-12">
          <div className="rise relative w-[min(280px,64vw)] shrink-0" style={rise(0)}>
            <CoverGlow url={book.coverUrl} seed={book.title} />
            <Cover book={book} size="lg" className="relative" />
          </div>
          <div className="min-w-0 flex-[1_1_420px]">
            <p className="rise eyebrow mb-3" style={rise(1)}>
              {volume ? `${volume.direction === "rtl" ? "Manga · right to left" : "Comic · left to right"}` : book.categories.slice(0, 3).join(" · ") || "Book"}
            </p>
            <h1 className="rise font-display text-[clamp(36px,4.6vw,56px)] leading-[1.04] font-semibold tracking-[-0.02em] text-balance" style={rise(2)}>
              {book.title}
            </h1>
            {book.subtitle ? (
              <p className="rise mt-2 font-reading text-xl leading-snug text-body" style={rise(2)}>
                {book.subtitle}
              </p>
            ) : null}
            <p className="rise mt-3.5 text-base text-body" style={rise(3)}>
              {book.authors.length ? "by " : "Unknown author"}
              {book.authors.map((author, i) => (
                <span key={author}>
                  {i > 0 ? ", " : ""}
                  <Link
                    href={`/author/${encodeURIComponent(author)}?book=${encodeURIComponent(book.id)}`}
                    className="font-bold text-accent underline underline-offset-4 hover:text-[#ffd38a]"
                  >
                    {author}
                  </Link>
                </span>
              ))}
              {meta ? ` · ${meta}` : ""}
            </p>
            {/* "Book 2 of 9 in The Expanse": the series is looked up on the first visit, so it streams in. */}
            <div className="mt-1.5">
              <Suspense fallback={null}>
                <SeriesLine book={book} />
              </Suspense>
            </div>
            <div className="rise mt-4 flex flex-wrap gap-2" style={rise(4)}>
              <span className="rounded-full bg-accent-soft px-3 py-1.5 text-[13px] font-bold text-accent">
                {shelf ? (shelf.status === "reading" ? `Reading · ${Math.round(shelf.progress * 100)}%` : SHELF_NAMES[shelf.status]) : "Not on a shelf"}
              </span>
              {access === "public" ? (
                <span className="rounded-full bg-accent px-3 py-1.5 text-xs font-extrabold tracking-[0.06em] text-accent-contrast uppercase">Free edition</span>
              ) : null}
              {hasAudio ? (
                <span className="rounded-full bg-violet-soft px-3 py-1.5 text-[13px] font-bold text-violet">Audiobook{voice ? ` · read by ${voice}` : ""}</span>
              ) : null}
            </div>

            {ratings.length ? (
              <div className="mt-6 grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-3 sm:grid-cols-[repeat(auto-fit,minmax(200px,1fr))]">
                {ratings.map((rating, i) => {
                  const top = best?.source === rating.source;
                  return (
                    <div
                      key={rating.source}
                      className={`rise rounded-[14px] border bg-surface px-4 py-3.5 ${top ? "border-[rgba(245,181,68,0.45)]" : "border-border"}`}
                      style={rise(5 + i)}
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-[13px] font-bold text-body">
                          {rating.url ? (
                            <a href={rating.url} target="_blank" rel="noreferrer" className="hover:text-foreground hover:underline">
                              {rating.name}
                            </a>
                          ) : (
                            rating.name
                          )}
                          {top ? <span className="ml-2 text-[11px] font-extrabold tracking-[0.1em] text-accent uppercase">Highest</span> : null}
                        </span>
                        <span className="font-display text-[26px] font-semibold text-foreground tabular-nums">{score(rating.average)}</span>
                      </div>
                      <div className="mt-2 h-[5px] overflow-hidden rounded-[5px] bg-track">
                        <div className="grow h-full rounded-[5px] bg-accent" style={{ width: `${Math.min(100, (rating.average / 5) * 100)}%`, animationDelay: `${150 + i * 100}ms` }} />
                      </div>
                      <span className="mt-1.5 block text-xs text-muted">
                        {plural(rating.count, "rating")}
                        {rating.count < 10 ? " · few ratings" : ""}
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="mt-6 inline-block rounded-[14px] border border-dashed border-white/14 bg-surface px-4 py-3.5 text-sm text-body">No ratings found for this book yet.</p>
            )}

            <div className="rise mt-6 flex flex-wrap gap-3" style={rise(8)}>
              {hasAudio ? (
                <Link
                  href={`/listen/${encodeURIComponent(book.id)}`}
                  className="inline-flex min-h-[52px] items-center gap-2.5 rounded-full bg-violet px-6 text-base font-extrabold text-violet-contrast shadow-[0_14px_34px_-12px_rgba(169,155,255,.7)] transition hover:brightness-110 active:scale-[0.97]"
                >
                  <Glyph name="play" size={20} />
                  Listen and read along
                </Link>
              ) : null}
              {volume ? (
                <Link
                  href={`/read/${encodeURIComponent(book.id)}`}
                  className="inline-flex min-h-[52px] items-center gap-2.5 rounded-full bg-accent px-6 text-base font-extrabold text-accent-contrast transition hover:brightness-110 active:scale-[0.97]"
                >
                  <Glyph name="pages" size={20} />
                  {volume.pageAt ? `Read · page ${volume.page}` : "Start reading"}
                </Link>
              ) : null}
              {!shelf ? (
                <form action={shelfAction}>
                  <input type="hidden" name="bookId" value={book.id} />
                  <input type="hidden" name="intent" value="status" />
                  <input type="hidden" name="status" value="want" />
                  <SubmitButton
                    pendingLabel="Adding…"
                    className="inline-flex min-h-[52px] items-center gap-2 rounded-full bg-accent px-6 text-base font-extrabold text-accent-contrast transition hover:brightness-110 active:scale-[0.97] disabled:opacity-60"
                  >
                    <Glyph name="plus" size={18} />
                    Add to Want to read
                  </SubmitButton>
                </form>
              ) : null}
            </div>
          </div>
        </div>
      </section>

      <div className="flex flex-wrap items-start gap-8 px-4 pt-9 pb-12 md:px-8">
        <div className="flex min-w-0 flex-[2_1_560px] flex-col gap-9">
          <section aria-labelledby="about">
            <h2 id="about" className="mb-3 font-display text-[28px] font-semibold tracking-[-0.02em]">About the book</h2>
            {description ? (
              <p className="max-w-[72ch] font-reading text-[19px] leading-[1.7] whitespace-pre-line text-[#e6e1d8]">{description}</p>
            ) : (
              <p className="text-[15px] text-body">No description in the catalogues for this book.</p>
            )}
            {book.categories.length ? (
              <div className="mt-4 flex flex-wrap gap-2">
                {book.categories.slice(0, 6).map((category) => (
                  <span key={category} className="rounded-full bg-surface-2 px-3 py-1.5 text-[13px] text-body">{category}</span>
                ))}
              </div>
            ) : null}
            {facts.length ? <p className="mt-3.5 text-[13px] text-muted">{facts.join(" · ")}</p> : null}
          </section>

          <Suspense fallback={null}>
            <SeriesPanel book={book} />
          </Suspense>

          <OpenLibraryCards rating={openLibrary} readers={opinions?.readers} />

          {opinions?.reception ? <CriticsSection reception={opinions.reception} /> : null}

          <DigestPanel bookId={book.id} digest={getDigest(book.id)} configured={claudeConfigured()} />

          {opinions ? <OpinionsPanel opinions={opinions} /> : null}

          <Suspense fallback={<SimilarBooksLoading />}>
            <SimilarBooks book={book} />
          </Suspense>
        </div>

        <aside className="flex min-w-0 flex-[1_1_340px] flex-col gap-5 max-[960px]:order-first">
          <AudioPanel bookId={book.id} status={status} />
          <MangaPanel bookId={book.id} volume={volume} />
          <MyShelf
            bookId={book.id}
            title={book.title}
            shelf={shelf ?? null}
            follows={hasAudio ? "audio" : volume ? "pages" : null}
          />
          <Link
            href={`/admin/books/${encodeURIComponent(book.id)}`}
            className="flex items-center justify-between gap-3 rounded-[14px] border border-dashed border-white/14 px-[18px] py-4 text-[13px] font-semibold text-body transition hover:border-surface-3 hover:text-foreground"
          >
            <span>Uploads, narration and the free edition for this book — Admin</span>
            <Glyph name="out" size={18} />
          </Link>
        </aside>
      </div>
    </div>
  );
}
