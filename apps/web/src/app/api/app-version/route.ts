import { APK_FILE, APP_VERSION } from "@/lib/version";
import fs from "node:fs";
import { publicOrigin } from "@/lib/origin";

/**
 * Public, no sign-in: the installed phone app has no store to update it, so it asks here whether a
 * newer build exists (apps/mobile/lib/updates.dart), even from the sign-in screen.
 */
export async function GET(request: Request) {
  const origin = publicOrigin(request);
  return Response.json({
    version: APP_VERSION,
    androidDownloadUrl: fs.existsSync(APK_FILE) ? `${origin}/Bookly.apk` : null,
  });
}
