import fs from "node:fs";
import path from "node:path";
import { DATA_DIR } from "./db";

/**
 * The released version this server is running: apps/web/package.json, which `pnpm release` keeps
 * in step with the root package.json and the phone app's pubspec.yaml (scripts/sync-version.mjs).
 * Read once; it only changes with a deploy, which restarts the app.
 */
export const APP_VERSION: string = (() => {
  try {
    return (JSON.parse(fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8")) as { version?: string }).version ?? "dev";
  } catch {
    return "dev";
  }
})();

/** Where the release workflow puts the newest Android build (outside the checkout, beside the data). */
export const APK_FILE = path.join(DATA_DIR, "releases", "Bookly.apk");
