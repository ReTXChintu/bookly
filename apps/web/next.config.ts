import type { NextConfig } from "next";

// Cache Components is off on purpose: every page here is per-user data read
// from a synchronous SQLite file, so nothing should be prerendered at build time.
const nextConfig: NextConfig = {
  // pdf.js loads its worker module at run time; bundling it breaks that, so Node loads it as is.
  serverExternalPackages: ["better-sqlite3", "pdfjs-dist"],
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
