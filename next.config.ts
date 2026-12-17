import type { NextConfig } from "next";
// Imported for its side effect: it throws on boot if any required variable is
// missing. Next loads .env files before this config, so the check sees them.
import "./lib/env";

const nextConfig: NextConfig = {
  // Lets a phone on the same Wi-Fi open the dev server by this machine's
  // address. Without it Next blocks the page's scripts there, so nothing that
  // needs a click (the theme switch included) works. Development only.
  allowedDevOrigins: ["10.228.171.*"],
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
