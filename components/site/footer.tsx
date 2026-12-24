import Link from "next/link";
import { Logo } from "@/components/ui/logo";
import { CONTACT } from "@/components/site/operator";
import { COLUMN } from "@/components/site/header";

// The foot of every page someone can read signed out. Everything it lists is
// there: a section of the landing page, a page, or an address that's answered.

const GROUPS = [
  {
    title: "What it does",
    links: [
      { href: "#what", name: "The map" },
      { href: "#ask-a-question", name: "Ask a question" },
      { href: "#explain", name: "Explain a file" },
      { href: "#pull-requests", name: "Pull requests" },
      { href: "#frameworks", name: "Frameworks" },
    ],
  },
  {
    title: "How it works",
    links: [
      { href: "#different", name: "Why it's different" },
      { href: "#how", name: "The four steps" },
      { href: "#numbers", name: "Numbers" },
      { href: "#limits", name: "What it won't do" },
    ],
  },
  {
    title: "Try it",
    links: [
      { href: "/demo", name: "Open a demo" },
      { href: "#map", name: "See a sample" },
      { href: "/sign-up", name: "Create an account" },
      { href: "/sign-in", name: "Sign in" },
    ],
  },
  {
    title: "Small print",
    links: [
      { href: "/privacy", name: "Privacy policy" },
      { href: "/terms", name: "Terms of use" },
      { href: `mailto:${CONTACT}`, name: "Contact" },
    ],
  },
];

const LINK = "inline-block rounded-sm py-1 leading-5 text-ink-muted hover:text-ink";

/** One that goes to another page is Next's own; a jump within this page, or an address, is a plain one. */
function FooterLink({ href, name }: { href: string; name: string }) {
  return href.startsWith("/") ? (
    <Link href={href} className={LINK}>
      {name}
    </Link>
  ) : (
    <a href={href} className={LINK}>
      {name}
    </a>
  );
}

// Drawn in the units the letters are set in: 320 to the em, standing on y = 300.
// The mark's own coil sits in the bowl of the "c", and its thread runs through
// the rest to be the dot of the "i", which is why that letter is set without one.
const THREAD =
  "M81 217a12 12 0 0 1 24 0a24 24 0 0 1-48 0a36 36 0 0 1 72 0C129 252 172 254 206 232S276 176 331 180S424 246 490 214S540 170 581 196S690 246 734 206S800 88 854 88";
/** Where the thread passes in front of a stroke. Everywhere else it goes behind, so it weaves. */
const IN_FRONT = [
  { from: 238, to: 331 },
  { from: 416, to: 490 },
  { from: 581, to: 655 },
  { from: 734, to: 854 },
];

/** The name, as wide as the page and running off the bottom of it, with the clew's thread through it. */
function Threaded() {
  const thread = <path d={THREAD} className="stroke-accent" strokeWidth="5" strokeLinecap="round" />;
  return (
    <svg aria-hidden viewBox="13 52 1034 212" fill="none" className="block w-full select-none">
      <clipPath id="thread-in-front">
        {IN_FRONT.map(({ from, to }) => (
          <rect key={from} x={from} y="0" width={to - from} height="320" />
        ))}
      </clipPath>
      {thread}
      <text x="0" y="300" fontSize="320" fontWeight="600" letterSpacing="-3" className="fill-raised">
        clewv&#305;a
      </text>
      <g clipPath="url(#thread-in-front)">{thread}</g>
      <circle cx="854" cy="88" r="20" className="fill-accent" />
    </svg>
  );
}

/** On the landing page its links are jumps within it. From anywhere else they go there first. */
export function SiteFooter({ onLanding = false }: { onLanding?: boolean }) {
  return (
    <footer className="overflow-hidden border-t border-line bg-panel">
      <div className={`${COLUMN} grid gap-x-14 gap-y-12 pt-16 pb-14 lg:grid-cols-[minmax(0,1fr)_auto] lg:pb-20`}>
        <div>
          <Logo />
          <p className="max-w-[38ch] pt-4 leading-6 text-ink-muted">
            A clew is a ball of thread, the kind unwound to find the way back out of a labyrinth. Clewvia is that thread
            through code you didn&apos;t write.
          </p>
          <p className="pt-6 text-[13px] text-ink-muted">© 2026 Clewvia</p>
        </div>
        <nav aria-label="Footer" className="grid grid-cols-2 gap-x-8 gap-y-10 sm:grid-cols-4 lg:gap-x-14">
          {GROUPS.map(({ title, links }) => (
            <div key={title}>
              <p className="pb-2 font-medium">{title}</p>
              <ul className="space-y-1">
                {links.map(({ href, name }) => (
                  <li key={name}>
                    {/* Not "/", which is the dashboard to someone signed in. */}
                    <FooterLink href={href.startsWith("#") && !onLanding ? `/landing${href}` : href} name={name} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      </div>
      <div className={COLUMN}>
        <Threaded />
      </div>
    </footer>
  );
}
