import { pipelineCount, rail } from "@/lib/studio";
import { studioJson } from "../respond";

/** What is narrating, the queue with estimated start times, what needs attention and what is done. */
export async function GET() {
  return studioJson(() => ({ ...rail(), pipeline: pipelineCount() }));
}
