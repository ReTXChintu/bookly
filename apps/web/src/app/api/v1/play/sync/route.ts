import { unauthorized } from "@/lib/api";
import { playConnected, syncPlay } from "@/lib/play";

/** The phone's "Sync" button: brings in the Play Books library and evens out reading progress both ways. */
export async function POST() {
  const denied = await unauthorized();
  if (denied) return denied;
  if (!playConnected()) {
    return Response.json({ error: "Google Play Books is not connected. Connect it in Admin, Settings, on the web." }, { status: 409 });
  }
  try {
    return Response.json({ ok: true, summary: await syncPlay() });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "The sync with Google Play Books failed." }, { status: 502 });
  }
}
