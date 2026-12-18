import { LibraryStudio } from "@/components/studio/library/LibraryStudio";
import { LOCKED_MESSAGE, SCAN_MESSAGE } from "@/lib/pdf-to-epub";
import { library } from "@/lib/studio";

// What the upload forms report back (from the old book pages and plain form posts).
const AUDIO: Record<string, { text: string; kind: "ok" | "danger" }> = {
  queued: { text: "Upload received. It is in the queue.", kind: "ok" },
  kept: { text: "Saved as the book’s text.", kind: "ok" },
  missing: { text: "Choose an EPUB or PDF file first.", kind: "danger" },
  "too-big": { text: "That file is larger than 100 MB.", kind: "danger" },
  "not-epub": { text: "That file is not an EPUB or a PDF.", kind: "danger" },
  "pdf-locked": { text: LOCKED_MESSAGE, kind: "danger" },
  "pdf-scan": { text: SCAN_MESSAGE, kind: "danger" },
  "pdf-broken": { text: "This PDF could not be opened: the file looks damaged. Try another copy, or an EPUB.", kind: "danger" },
  drm: { text: "That EPUB is copy-protected (DRM), so it can’t be narrated.", kind: "danger" },
  failed: { text: "The upload could not be saved.", kind: "danger" },
};
const MANGA: Record<string, { text: string; kind: "ok" | "danger" }> = {
  saved: { text: "Manga pages saved.", kind: "ok" },
  removed: { text: "Manga pages removed.", kind: "ok" },
  missing: { text: "Choose a CBZ or EPUB file first.", kind: "danger" },
  "too-big": { text: "That file is larger than 250 MB.", kind: "danger" },
  cbr: { text: "That is a CBR (RAR) file. Convert it to CBZ first.", kind: "danger" },
  cb7: { text: "That is a CB7 (7-Zip) file. Convert it to CBZ first.", kind: "danger" },
  pdf: { text: "PDFs are not supported. Upload a CBZ, or an EPUB whose pages are pictures.", kind: "danger" },
  "not-archive": { text: "That file is not a CBZ or an EPUB.", kind: "danger" },
  "no-pages": { text: "No page pictures were found in that file.", kind: "danger" },
  "text-epub": { text: "That EPUB is a text book, not pages of pictures.", kind: "danger" },
  drm: { text: "That EPUB is copy-protected (DRM), so its pages can’t be read.", kind: "danger" },
  failed: { text: "The upload could not be saved.", kind: "danger" },
};

/** The studio's Library tab. `?book=<id>` opens that book's panel. */
export default async function LibraryPage({ searchParams }: PageProps<"/admin/library">) {
  const params = await searchParams;
  const one = (key: string) => (typeof params[key] === "string" ? (params[key] as string) : undefined);
  const message = AUDIO[one("audio") ?? ""] ?? MANGA[one("manga") ?? ""];
  return <LibraryStudio initialItems={library()} initialBook={one("book")} message={message} />;
}
