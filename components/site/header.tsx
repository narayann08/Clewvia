import Link from "next/link";
import { Logo } from "@/components/ui/logo";
import { ThemeControl } from "@/components/ui/theme";

// The width and the header of every page someone can read signed out: the
// landing page, the demo's list, and the privacy policy and terms.

export const COLUMN = "mx-auto w-full max-w-[1188px] px-6";

/** The few of the landing page's sections that say what it does, for its header. The footer has them all. */
export const SECTIONS = [
  { href: "#how", name: "How it works" },
  { href: "#ask", name: "Ask and explain" },
  { href: "#pull-requests", name: "Pull requests" },
];

const QUIET = "flex h-8 items-center rounded-md px-3 font-medium whitespace-nowrap text-ink-muted hover:text-ink";

/**
 * Part of the page until it's scrolled, then a bar over it (.site-bar in
 * globals.css). Without sections, as on the legal pages, the mark leads back to
 * the landing page instead.
 */
export function SiteHeader({ sections = [] }: { sections?: typeof SECTIONS }) {
  return (
    <header className="site-bar sticky top-0 z-10 border-b border-line bg-canvas/90 backdrop-blur-xl">
      <div className={`${COLUMN} flex h-16 items-center gap-1`}>
        <Link href="/" className="mr-auto rounded-md">
          <Logo />
        </Link>
        {sections.length > 0 && (
          <nav aria-label="On this page" className="flex gap-1 max-md:hidden">
            {sections.map((section) => (
              <a key={section.href} href={section.href} className={QUIET}>
                {section.name}
              </a>
            ))}
          </nav>
        )}
        <Link href="/sign-in" className={`${QUIET} max-sm:hidden`}>
          Sign in
        </Link>
        <ThemeControl bare />
        <Link
          href="/sign-up"
          className="ml-2 flex h-8 items-center rounded-full bg-accent px-4 font-medium whitespace-nowrap text-on-accent hover:bg-accent/90"
        >
          Get started
        </Link>
      </div>
    </header>
  );
}
