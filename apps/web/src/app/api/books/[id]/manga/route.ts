import { NextResponse, type NextRequest } from "next/server";
import { isSignedIn } from "@/lib/auth";
import { loadBook } from "@/lib/books";
import { isDirection, MAX_UPLOAD_BYTES, removeVolume, saveVolume } from "@/lib/manga";
import { here } from "@/lib/origin";

/** The Manga card's forms on a book's page: upload a volume (CBZ or image EPUB), or remove it. */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/books/[id]/manga">) {
  if (!(await isSignedIn())) return NextResponse.redirect(here(request, "/login"), 303);
  const { id } = await ctx.params;
  const back = (result: string) => NextResponse.redirect(here(request, `/admin/books/${encodeURIComponent(id)}?manga=${result}#manga`), 303);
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
