import { unauthorized } from "@/lib/api";
import { getSuggestions } from "@/lib/suggestions";

/** The home feed for the mobile app: groups of books suggested from what is on the shelves. */
export async function GET() {
  const denied = await unauthorized();
  if (denied) return denied;
  return Response.json(await getSuggestions());
}
