import type { NextRequest } from "next/server";
import { unauthorized } from "@/lib/api";
import { searchBooks } from "@/lib/books";

export async function GET(request: NextRequest) {
  const denied = await unauthorized();
  if (denied) return denied;
  const query = request.nextUrl.searchParams.get("q")?.trim();
  if (!query) return Response.json({ books: [], notices: [] });
  return Response.json(await searchBooks(query));
}
