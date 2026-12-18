import { library } from "@/lib/studio";
import { studioJson } from "../respond";

export async function GET() {
  return studioJson(() => ({ items: library() }));
}
