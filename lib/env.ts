// Every environment variable the app depends on, checked once at boot.
// next.config.ts imports this file, so `next dev`, `next build` and
// `next start` stop immediately with the missing names, instead of a blank
// key surfacing later as an unrelated-looking auth or network error.
// Clerk reads its own variables; they are listed so a missing one still
// stops the boot.

const REQUIRED = [
  "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY",
  "CLERK_SECRET_KEY",
  "NEXT_PUBLIC_CLERK_SIGN_IN_URL",
  "NEXT_PUBLIC_CLERK_SIGN_UP_URL",
  "NEXT_PUBLIC_CLERK_SIGN_IN_FALLBACK_REDIRECT_URL",
  "NEXT_PUBLIC_CLERK_SIGN_UP_FALLBACK_REDIRECT_URL",
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_SECRET_KEY",
  "GEMINI_API_KEY",
] as const;

type EnvName = (typeof REQUIRED)[number];

const missing = REQUIRED.filter((name) => !process.env[name]?.trim());
if (missing.length > 0) {
  throw new Error(
    `Missing environment variables: ${missing.join(", ")}. Set them in .env.local.`,
  );
}

function read(name: EnvName): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing environment variable ${name}.`);
  return value;
}

export const env = {
  supabaseUrl: read("NEXT_PUBLIC_SUPABASE_URL"),
  supabasePublishableKey: read("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"),
  // Server only: it bypasses row-level security. Nothing in the browser can
  // read it, because it has no NEXT_PUBLIC_ prefix.
  supabaseSecretKey: read("SUPABASE_SECRET_KEY"),
  geminiApiKey: read("GEMINI_API_KEY"),
};
