import { ClerkLoading } from "@clerk/nextjs";
import Link from "next/link";
import { Logo } from "@/components/ui/logo";
import { ThemeControl } from "@/components/ui/theme";

// Signing in, signing up and the moment a workspace opens: one quiet screen
// with what's asked for in the middle.
export function WayIn({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-16 items-center justify-between border-b border-line px-6">
        <Link href="/" className="rounded-md">
          <Logo />
        </Link>
        <ThemeControl />
      </header>
      <main className="flex flex-1 flex-col items-center justify-center gap-6 px-4 py-12">
        {children}
        <p className="max-w-[40ch] text-center text-[13px] leading-5 text-ink-muted">
          Public repositories only. Signing in says who you are and nothing more. See the{" "}
          <Link href="/privacy" className="underline decoration-line underline-offset-2 hover:text-ink">
            privacy policy
          </Link>{" "}
          and{" "}
          <Link href="/terms" className="underline decoration-line underline-offset-2 hover:text-ink">
            terms
          </Link>
          .
        </p>
      </main>
    </div>
  );
}

/**
 * Where Clerk's form will be, until its script has loaded, so the screen isn't
 * empty while it does. Roughly its size, so nothing jumps when it arrives.
 */
export function FormLoading({ what }: { what: string }) {
  return (
    <ClerkLoading>
      <div
        role="status"
        className="flex h-[460px] w-full max-w-[400px] items-center justify-center rounded-xl border border-line bg-panel text-ink-muted"
      >
        Loading {what}…
      </div>
    </ClerkLoading>
  );
}
