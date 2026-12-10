/**
 * PM2 process for production (the VPS). Settings come from the root .env; see .env.example.
 *
 *   pnpm install --frozen-lockfile
 *   pnpm build
 *   pm2 startOrReload ecosystem.config.cjs && pm2 save
 *
 * scripts/deploy.sh does all of that for a given tag.
 */
const path = require("node:path");
const { ROOT, readEnv } = require("./scripts/read-env.cjs");

const env = readEnv();
const port = Number(env.PORT);
if (!Number.isInteger(port) || port < 1024) throw new Error("Set PORT in the root .env (see .env.example).");

module.exports = {
  apps: [
    {
      name: env.PM2_APP_NAME || "bookly",
      cwd: path.join(ROOT, "apps/web"),
      script: path.join(ROOT, "apps/web/server.mjs"),
      // The same Node that installed the dependencies: the database driver is compiled for one Node version.
      interpreter: process.execPath,
      exec_mode: "fork",
      instances: 1, // one process only: it owns the SQLite database and the narration watcher
      autorestart: true,
      max_restarts: 10,
      time: true,
      env: {
        NODE_ENV: "production",
        PORT: String(port),
        // The database, uploaded EPUBs and audio. Outside the checkout, so a deploy never touches them.
        BOOKLY_DATA_DIR: env.BOOKLY_DATA_DIR || path.join(ROOT, "apps/web/data"),
        SSL_CERT_PATH: env.SSL_CERT_PATH || "",
        SSL_KEY_PATH: env.SSL_KEY_PATH || "",
      },
    },
  ],
};
