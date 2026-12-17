import Link from "next/link";
import { ArrowIcon } from "@/components/icons";
import { Logo } from "@/components/logo";
import { ThemeControl } from "@/components/theme";

// The header and footer of every page someone can read signed out: the landing
// page, and the privacy policy and terms.

export const COLUMN = "mx-auto w-full max-w-[1188px] px-6";

/** The landing page's sections, for its header and footer. */
export const SECTIONS = [
  { href: "#different", name: "Why it's different" },
  { href: "#ask", name: "Ask and explain" },
  { href: "#how", name: "How it works" },
  { href: "#limits", name: "What it won't do" },
];

const LEGAL = [
  { href: "/privacy", name: "Privacy" },
  { href: "/terms", name: "Terms" },
];

/** Without sections, as on the legal pages, the mark leads back to the landing page instead. */
export function SiteHeader({ sections = [] }: { sections?: typeof SECTIONS }) {
  return (
    <header className="sticky top-0 z-10 border-b border-line bg-canvas/95 backdrop-blur-sm">
      <div className={`${COLUMN} grid h-16 grid-cols-[1fr_auto] items-center gap-3 lg:grid-cols-[1fr_auto_1fr]`}>
        <Link href="/" className="w-fit rounded-md">
          <Logo />
        </Link>
        {sections.length > 0 ? (
          <nav aria-label="On this page" className="hidden items-center rounded-xl border border-line bg-panel p-1 lg:flex">
            {sections.map((section) => (
              <a
                key={section.href}
                href={section.href}
                className="flex h-8 items-center rounded-lg px-3.5 font-medium text-ink-muted hover:bg-raised hover:text-ink"
              >
                {section.name}
              </a>
            ))}
          </nav>
        ) : (
          <span className="max-lg:hidden" />
        )}
        <div className="flex items-center justify-end gap-2">
          <ThemeControl />
          <Link
            href="/sign-in"
            className="flex h-9 items-center rounded-lg px-3 font-medium text-ink-muted hover:text-ink max-sm:hidden"
          >
            Sign in
          </Link>
          <Link
            href="/sign-up"
            className="flex h-9 items-center gap-2 rounded-lg bg-accent px-4 font-medium whitespace-nowrap text-on-accent hover:bg-accent/90"
          >
            Get started
            <ArrowIcon />
          </Link>
        </div>
      </div>
    </header>
  );
}

function FooterLinks({ title, links }: { title: string; links: { href: string; name: string }[] }) {
  return (
    <nav aria-label={title}>
      <p className="pb-3 font-medium">{title}</p>
      <ul className="space-y-2 leading-6">
        {links.map((link) => (
          <li key={link.href}>
            <a href={link.href} className="rounded-sm text-ink-muted hover:text-ink">
              {link.name}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function SiteFooter({ sections = [] }: { sections?: typeof SECTIONS }) {
  return (
    <footer className="border-t border-line">
      <div className={`${COLUMN} grid gap-x-16 gap-y-10 pt-14 pb-10 md:grid-cols-[minmax(0,1fr)_auto_auto]`}>
        <div>
          <Logo />
          <p className="max-w-[40ch] pt-4 leading-6 text-ink-muted">
            A clew is a ball of thread, the kind unwound to find the way back out of a labyrinth. Clewvia is that thread
            through code you didn&apos;t write.
          </p>
        </div>
        {sections.length > 0 && <FooterLinks title="On this page" links={sections} />}
        <FooterLinks title="Legal" links={LEGAL} />
      </div>
      <div className={`${COLUMN} border-t border-line py-6 text-[13px] text-ink-muted`}>
        A dependency map of a public GitHub repository
      </div>
    </footer>
  );
}
