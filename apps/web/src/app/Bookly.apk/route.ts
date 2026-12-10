import fs from "node:fs";
import { Readable } from "node:stream";
import { APK_FILE, APP_VERSION } from "@/lib/version";

/**
 * The Android app, always at the same address so the update banner and any saved link keep working.
 * The release workflow copies each new build to APK_FILE (see .github/workflows/release-deploy.yml).
 */
export async function GET() {
  if (!fs.existsSync(APK_FILE)) return new Response("No Android build has been released yet.", { status: 404 });
  const size = fs.statSync(APK_FILE).size;
  return new Response(Readable.toWeb(fs.createReadStream(APK_FILE)) as ReadableStream, {
    headers: {
      "Content-Type": "application/vnd.android.package-archive",
      "Content-Length": String(size),
      "Content-Disposition": `attachment; filename="Bookly-${APP_VERSION}.apk"`,
      "Cache-Control": "no-cache",
    },
  });
}
