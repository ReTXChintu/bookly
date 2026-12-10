import type { NextConfig } from "next";

// Cache Components is off on purpose: every page here is per-user data read
// from a synchronous SQLite file, so nothing should be prerendered at build time.
const nextConfig: NextConfig = {
  serverExternalPackages: ["better-sqlite3"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
