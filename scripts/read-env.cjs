// Reads the root .env without any dependency, for ecosystem.config.cjs and the deploy script.
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");

/** KEY=value lines; quotes around a value are optional; # starts a comment line. */
function readEnv() {
  let text = "";
  try {
    text = fs.readFileSync(path.join(ROOT, ".env"), "utf8");
  } catch {
    return {}; // no .env yet: a checkout nobody has configured
  }
  const env = {};
  for (const line of text.split("\n").map((row) => row.trim())) {
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const name = line.slice(0, line.indexOf("=")).trim();
    env[name] = line.slice(line.indexOf("=") + 1).trim().replace(/^["']|["']$/g, "");
  }
  return env;
}

module.exports = { ROOT, readEnv };
