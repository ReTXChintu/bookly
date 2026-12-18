import { queueOp, type QueueOp, type Removed } from "@/lib/studio";
import { body, bookIdOf, str, studioJson } from "../respond";

const OPS: QueueOp[] = ["pause", "resume", "up", "down", "remove", "restore", "dismiss", "undismiss", "retry"];

/** The queue's buttons: `{ bookId, op, undo? }`. Removing returns what is needed to undo it. */
export async function POST(request: Request) {
  const data = await body(request);
  return studioJson(async () => {
    const op = str(data.op) as QueueOp;
    if (!OPS.includes(op)) throw new Error("Unknown action.");
    const undo = data.undo && typeof data.undo === "object" ? (data.undo as Removed) : undefined;
    if (undo && (typeof undo.state !== "string" || Number.isNaN(Date.parse(undo.createdAt)))) throw new Error("Unknown action.");
    return { ok: true, undo: await queueOp(bookIdOf(data.bookId), op, undo) };
  });
}
