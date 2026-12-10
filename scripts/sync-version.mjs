#!/usr/bin/env node
// release-it's after:bump hook (see .release-it.json). release-it bumps the root package.json; this
// carries the same version to apps/web/package.json (what the server reports to the phone app as the
// newest release) and to apps/mobile/pubspec.yaml (what the phone app is built as). The "+N" build
// number in pubspec is left alone: the release workflow derives Android's versionCode from the
// version itself (1.2.3 -> 10203), so it grows with every release.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const version = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(version ?? "")) {
  console.error("Usage: sync-version.mjs <major.minor.patch>");
  process.exit(1);
}
const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const webPath = join(root, "apps/web/package.json");
const web = JSON.parse(readFileSync(webPath, "utf8"));
web.version = version;
writeFileSync(webPath, `${JSON.stringify(web, null, 2)}\n`);
console.log(`apps/web/package.json -> ${version}`);

const pubspecPath = join(root, "apps/mobile/pubspec.yaml");
const pubspec = readFileSync(pubspecPath, "utf8");
const line = /^version:\s*.+$/m;
if (!line.test(pubspec)) {
  console.error(`No "version:" line in ${pubspecPath}`);
  process.exit(1);
}
writeFileSync(pubspecPath, pubspec.replace(line, (old) => `version: ${version}+${old.match(/\+(\d+)/)?.[1] ?? "1"}`));
console.log(`apps/mobile/pubspec.yaml -> ${version}`);
