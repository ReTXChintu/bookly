import { NextResponse, type NextRequest } from "next/server";
import { createJob, DEFAULT_VOICE, isVoice, type TtsModel } from "@/lib/audio";
import { isSignedIn } from "@/lib/auth";
import { loadBook } from "@/lib/books";
import { here } from "@/lib/origin";

const MAX_BYTES = 100 * 1024 * 1024;

/** Receives an EPUB from the upload form on a book's page and queues it for narration. */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/books/[id]/epub">) {
  if (!(await isSignedIn())) return NextResponse.redirect(here(request, "/login"), 303);
  const { id } = await ctx.params;
  const back = (result: string) => NextResponse.redirect(here(request, `/admin/books/${encodeURIComponent(id)}?audio=${result}#audiobook`), 303);
  if (!(await loadBook(id))) return new Response("No such book", { status: 404 });

  const form = await request.formData();
  const file = form.get("epub");
  if (!(file instanceof File) || file.size === 0) return back("missing");
  if (file.size > MAX_BYTES) return back("too-big");

  const bytes = Buffer.from(await file.arrayBuffer());
  // An EPUB is a zip archive, and every zip starts with "PK".
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) return back("not-epub");

  const chosen = form.get("model");
  const model: TtsModel = isVoice(chosen) ? chosen : DEFAULT_VOICE;
  try {
    createJob(id, bytes, model);
  } catch {
    return back("failed");
  }
  return back("queued");
}
