import type { NextRequest } from "next/server";
import { searchCatalogue, searchLocal } from "@/lib/studio";
import { studioJson } from "../respond";

/** The Narrate search: `scope=local` answers from the owner's own books at once; `catalogue` asks Google Books and Open Library. */
export async function GET(request: NextRequest) {
  const q = (request.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 200);
  const scope = request.nextUrl.searchParams.get("scope");
  return studioJson(async () => {
    if (!q) return { items: [], notices: [] };
    if (scope === "catalogue") return searchCatalogue(q);
    return { items: searchLocal(q), notices: [] };
  });
}
