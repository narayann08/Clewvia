import type { NextConfig } from "next";
// Imported for its side effect: it throws on boot if any required variable is
// missing. Next loads .env files before this config, so the check sees them.
import "./lib/env";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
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
