import { networkInterfaces } from "node:os";
import type { NextConfig } from "next";
// Imported for its side effect: it throws on boot if any required variable is
// missing. Next loads .env files before this config, so the check sees them.
import "./lib/env";

/** The addresses this machine has now, on whatever networks it's joined. */
const ownAddresses = Object.values(networkInterfaces()).flatMap((addresses) =>
  (addresses ?? []).filter((a) => a.family === "IPv4" && !a.internal).map((a) => a.address),
);

// Sent with every response. The policy leaves scripts out: pages are built
// ahead of time, so an inline script can't carry a nonce, and a policy that
// allows every inline script stops nothing. It also leaves out form-action,
// because Chrome applies that to where a form is redirected, and the landing
// page's form is sent on through Clerk to sign in.
const SECURITY_HEADERS = [
  // No other site can show this one inside a frame and borrow somebody's clicks.
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  // A map's address names the file selected on it, which is no other site's business.
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  // Browsers ignore this one over http, so it does nothing on localhost.
  { key: "Strict-Transport-Security", value: "max-age=63072000" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  headers: async () => [{ source: "/:path*", headers: SECURITY_HEADERS }],
  // Lets a phone on the same Wi-Fi open the dev server by this machine's
  // address. Without it Next blocks the page's scripts there, so nothing that
  // needs a click (the theme switch included) works. Read when the server
  // starts, because a Wi-Fi network hands out a new one each time: after
  // changing network, restart it. Development only.
  allowedDevOrigins: ownAddresses,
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
