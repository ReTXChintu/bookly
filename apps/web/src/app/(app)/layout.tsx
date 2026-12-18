import Link from "next/link";
import { Suspense } from "react";
import { logoutAction } from "@/app/actions";
import { HeaderSearch, HeaderSearchFallback, MainNav } from "@/components/MainNav";
import { PlayerProvider } from "@/components/reader/AudioProvider";
import { Glyph } from "@/components/reader/Glyph";
import { ListeningPill, MiniPlayer, type LastListened } from "@/components/reader/NowPlaying";
import { ToastProvider } from "@/components/reader/Toaster";
import { listJobs, listTracks, startPoint } from "@/lib/audio";
import { requireUser } from "@/lib/auth";
import { loadBookCover } from "@/lib/reader";

/** The audiobook that was listened to last, for the "Carry on listening" pill in the header. */
function lastListened(): LastListened | undefined {
  let latest: (LastListened & { at: string }) | undefined;
  for (const job of listJobs()) {
    if (job.tracksReady === 0) continue;
    const point = startPoint(job.bookId);
    if (!point || (latest && point.updatedAt <= latest.at)) continue;
    const chapter = listTracks(job.bookId).find((track) => track.index === point.track)?.title;
    if (chapter) latest = { bookId: job.bookId, title: job.title, chapter, at: point.updatedAt };
  }
  return latest ? { bookId: latest.bookId, title: latest.title, chapter: latest.chapter, coverUrl: loadBookCover(latest.bookId) } : undefined;
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  await requireUser();
  const listening = lastListened();
  return (
    <ToastProvider>
      <PlayerProvider>
        <header className="flex flex-wrap items-center gap-x-[22px] gap-y-3.5 border-b border-border px-4 py-[18px] md:px-8">
          <Link href="/" aria-label="Bookly, go to Shelves" className="flex min-h-11 items-center gap-2.5 pr-1.5 transition hover:brightness-110">
            <Glyph name="mark" size={36} strokeWidth={1.6} className="text-accent" />
            <span className="font-display text-[27px] font-semibold tracking-[-0.02em] text-foreground">Bookly</span>
          </Link>
          <div className="max-md:hidden">
            <MainNav />
          </div>
          <div className="min-w-[200px] flex-[1_1_240px] max-md:order-5 max-md:basis-full">
            <Suspense fallback={<HeaderSearchFallback />}>
              <HeaderSearch />
            </Suspense>
          </div>
          <div className="min-w-0 max-md:order-6 max-md:basis-full md:max-w-[340px]">
            <ListeningPill last={listening} />
          </div>
          <div className="flex items-center gap-2 max-md:order-2 max-md:ml-auto">
            <Link
              href="/admin"
              className="inline-flex min-h-[46px] items-center gap-2 rounded-[14px] border border-border bg-surface px-3.5 sm:px-[18px] text-sm font-bold text-body transition hover:brightness-125 active:scale-[0.97]"
            >
              <Glyph name="sliders" size={18} />
              <span className="max-sm:sr-only">Admin</span>
            </Link>
            <form action={logoutAction}>
              <button
                type="submit"
                aria-label="Sign out"
                title="Sign out"
                className="grid h-[46px] w-[46px] place-items-center rounded-[14px] text-muted transition hover:bg-surface-2 hover:text-foreground"
              >
                <Glyph name="signout" size={20} />
              </button>
            </form>
          </div>
        </header>
        <main className="flex flex-1 flex-col">{children}</main>
        <MiniPlayer />
      </PlayerProvider>
    </ToastProvider>
  );
}
