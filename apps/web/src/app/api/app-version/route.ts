import { APK_FILE, APP_VERSION } from "@/lib/version";
import fs from "node:fs";

/**
 * Public, no sign-in: the installed phone app has no store to update it, so it asks here whether a
 * newer build exists (apps/mobile/lib/updates.dart), even from the sign-in screen.
 */
export async function GET(request: Request) {
  // The address the phone used to get here. Not request.url: behind server.mjs that names Next's own
  // listener, not the public host and port.
  const host = request.headers.get("host") ?? new URL(request.url).host;
  const proto = request.headers.get("x-forwarded-proto") ?? new URL(request.url).protocol.replace(":", "");
  const origin = `${proto}://${host}`;
  return Response.json({
    version: APP_VERSION,
    androidDownloadUrl: fs.existsSync(APK_FILE) ? `${origin}/Bookly.apk` : null,
  });
}
