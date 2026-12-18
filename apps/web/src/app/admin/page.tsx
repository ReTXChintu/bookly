import { redirect } from "next/navigation";
import { NarrateStudio } from "@/components/studio/narrate/NarrateStudio";
import { loadBook } from "@/lib/books";
import { picks, rail, studioBook } from "@/lib/studio";

// Messages from the Google sign-in and the settings forms belong to Settings.
const SETTINGS_KEYS = ["play", "saved", "removed", "password", "sync"];

/** The studio's first tab, Narrate. `?book=<id>` opens that book's narration card (`&step=2` at the voice, to narrate again). */
export default async function NarratePage({ searchParams }: PageProps<"/admin">) {
  const params = await searchParams;
  if (SETTINGS_KEYS.some((key) => typeof params[key] === "string")) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) if (typeof value === "string") query.set(key, value);
    redirect(`/admin/settings?${query}`);
  }
  const bookId = typeof params.book === "string" ? params.book : undefined;
  const book = bookId ? await loadBook(bookId).catch(() => undefined) : undefined;
  return (
    <NarrateStudio
      initialPicks={picks()}
      initialRail={rail()}
      initialFlow={book ? { book: studioBook(book), step: params.step === "2" ? 2 : 1 } : undefined}
    />
  );
}
