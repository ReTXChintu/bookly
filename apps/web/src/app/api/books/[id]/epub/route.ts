import { NextResponse, type NextRequest } from "next/server";
import { DEFAULT_VOICE, isVoice, type TtsModel } from "@/lib/audio";
import { isSignedIn } from "@/lib/auth";
import { loadBook } from "@/lib/books";
import { here } from "@/lib/origin";
import { isPdf, PdfRefused } from "@/lib/pdf-to-epub";
import { acceptUpload } from "@/lib/studio";

const MAX_BYTES = 100 * 1024 * 1024;

/**
 * Receives an EPUB or a PDF for a book (a PDF is turned into a text EPUB on the way in) and
 * queues it for narration. From the narration studio (`respond`
 * set to "json") it answers with what was kept, and can place the book first in the queue
 * (`place` "next") or only keep the text (`narrate` "0"). A plain form is sent back to the
 * book in the Library.
 */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/books/[id]/epub">) {
  const { id } = await ctx.params;
  const url = request.nextUrl.searchParams;
  const wantsJson = url.get("respond") === "json";
  const fail = (code: string, message: string, status = 400) =>
    wantsJson ? NextResponse.json({ ok: false, code, error: message }, { status }) : back(code);
  const back = (result: string) => NextResponse.redirect(here(request, `/admin/library?book=${encodeURIComponent(id)}&audio=${result}`), 303);

  if (!(await isSignedIn())) return wantsJson ? NextResponse.json({ ok: false, error: "Sign in again." }, { status: 401 }) : NextResponse.redirect(here(request, "/login"), 303);
  if (!(await loadBook(id))) return new Response("No such book", { status: 404 });

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return fail("failed", "The upload could not be read.");
  }
  const file = form.get("epub");
  if (!(file instanceof File) || file.size === 0) return fail("missing", "Choose an EPUB or PDF file first.");
  if (file.size > MAX_BYTES) return fail("too-big", "That file is larger than 100 MB.");

  const bytes = Buffer.from(await file.arrayBuffer());
  // An EPUB is a zip archive, and every zip starts with "PK"; a PDF starts with "%PDF-".
  const pdf = isPdf(bytes);
  if (!pdf && (bytes[0] !== 0x50 || bytes[1] !== 0x4b)) return fail("not-epub", "That file is not an EPUB or a PDF.");

  const chosen = form.get("model");
  const model: TtsModel = isVoice(chosen) ? chosen : DEFAULT_VOICE;
  const place = form.get("place");
  try {
    const facts = await acceptUpload(id, bytes, file.name || (pdf ? "book.pdf" : "book.epub"), {
      narrate: form.get("narrate") !== "0",
      voice: model,
      place: place === "next" || place === "end" ? place : undefined,
    });
    if (wantsJson) return NextResponse.json(facts);
  } catch (error) {
    if (error instanceof PdfRefused) return fail(error.code, error.message);
    const message = error instanceof Error ? error.message : "The upload could not be saved.";
    return fail(/DRM/.test(message) ? "drm" : "failed", message);
  }
  return back(form.get("narrate") === "0" ? "kept" : "queued");
}
