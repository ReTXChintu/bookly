import type { NextRequest } from "next/server";
import { uploadPreview } from "@/lib/archive-uploads";
import { studioJson } from "../respond";

/** A short passage of one Internet Archive copy's text. */
export async function GET(request: NextRequest) {
  return studioJson(() => uploadPreview(request.nextUrl.searchParams.get("item") ?? ""));
}
