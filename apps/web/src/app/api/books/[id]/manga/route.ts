import { NextResponse, type NextRequest } from "next/server";
import { isSignedIn } from "@/lib/auth";
import { loadBook } from "@/lib/books";
import { isDirection, MAX_UPLOAD_BYTES, removeVolume, saveVolume } from "@/lib/manga";
import { here } from "@/lib/origin";

/**
 * Upload a book's manga volume (CBZ or image EPUB), or remove it. A plain form is sent back to the
 * book in the Library; the studio (`respond` set to "json") gets `{ ok, result }`.
 */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/books/[id]/manga">) {
  const { id } = await ctx.params;
  const wantsJson = request.nextUrl.searchParams.get("respond") === "json";
  const back = (result: string) =>
    wantsJson
      ? NextResponse.json(result === "saved" || result === "removed" ? { ok: true, result } : { ok: false, result, error: result })
      : NextResponse.redirect(here(request, `/admin/library?book=${encodeURIComponent(id)}&manga=${result}`), 303);
  if (!(await isSignedIn())) return wantsJson ? NextResponse.json({ ok: false, result: "signin" }, { status: 401 }) : NextResponse.redirect(here(request, "/login"), 303);
  if (!(await loadBook(id))) return new Response("No such book", { status: 404 });

  // Refuse an oversized upload before reading it into memory. The form adds a little to the file's size.
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_UPLOAD_BYTES + 1024 * 1024) return back("too-big");

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return back("failed");
  }
  if (form.get("intent") === "remove") {
    removeVolume(id);
    return back("removed");
  }
  const file = form.get("volume");
  if (!(file instanceof File) || file.size === 0) return back("missing");
  const direction = form.get("direction");
  return back(await saveVolume(id, file, isDirection(direction) ? direction : "rtl"));
}
