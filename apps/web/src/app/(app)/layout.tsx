import Link from "next/link";
import { Suspense } from "react";
import { logoutAction } from "@/app/actions";
import { Icon } from "@/components/Icon";
import { HeaderSearch, HeaderSearchFallback, MainNav } from "@/components/MainNav";
import { listJobs, listTracks, startPoint } from "@/lib/audio";
import { requireUser } from "@/lib/auth";

/** The audiobook that was listened to last, for the "carry on" button in the header. */
function lastListened(): { bookId: string; title: string; chapter: string } | undefined {
  let latest: { bookId: string; title: string; chapter: string; at: string } | undefined;
  for (const job of listJobs()) {
    if (job.tracksReady === 0) continue;
    const point = startPoint(job.bookId);
    if (!point || (latest && point.updatedAt <= latest.at)) continue;
    const chapter = listTracks(job.bookId).find((track) => track.index === point.track)?.title;
    if (chapter) latest = { bookId: job.bookId, title: job.title, chapter, at: point.updatedAt };
  }
  return latest;
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  await requireUser();
  const listening = lastListened();
  return (
    <>
      <header className="flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-border bg-surface px-4 py-3.5 md:px-8">
        <Link href="/" className="flex items-center gap-2 font-reading text-2xl font-semibold text-foreground">
          <Icon name="logo" size={26} className="text-accent" />
          Bookly
        </Link>
        <div className="max-md:order-3">
          <MainNav />
        </div>
        <div className="min-w-0 max-md:order-5 max-md:basis-full md:flex-[1_1_320px]">
          <Suspense fallback={<HeaderSearchFallback />}>
            <HeaderSearch />
          </Suspense>
        </div>
        {listening ? (
          <Link
            href={`/listen/${listening.bookId}`}
            aria-label={`Open the player: ${listening.title}, ${listening.chapter}`}
            className="flex min-h-11 min-w-0 items-center gap-2.5 rounded-full border border-border bg-background py-1 pr-3.5 pl-1.5 transition hover:border-control max-md:order-2 max-md:ml-auto max-md:flex-1 md:max-w-[280px]"
          >
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-accent text-accent-contrast">
              <Icon name="play" size={16} />
            </span>
            <span className="flex min-w-0 flex-col leading-[1.2]">
              <span className="truncate text-[13px] font-semibold text-foreground">{listening.title}</span>
              <span className="truncate text-xs text-muted">{listening.chapter} · Carry on listening</span>
            </span>
          </Link>
        ) : null}
        <form action={logoutAction} className="max-md:order-4 max-md:ml-auto">
          <button
            type="submit"
            className="flex h-11 items-center gap-2 rounded-xl px-2.5 text-[15px] font-semibold text-muted transition hover:bg-surface-2 hover:text-foreground"
          >
            <Icon name="signout" size={20} />
            <span className="max-sm:sr-only">Sign out</span>
          </button>
        </form>
      </header>
      <main className="flex flex-1 flex-col px-4 pt-6 pb-12 md:px-8 md:pt-7">{children}</main>
    </>
  );
}
