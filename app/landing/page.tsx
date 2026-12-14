import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { MapFigure, ReachFigure, ResolveFigure } from "@/components/landing/figures";
import { RepositoryForm } from "@/components/landing/repository-form";
import { ThemeControl } from "@/components/theme";
import { categoryName, swatchClass } from "@/lib/map/categories";
import { EXTRACTS_ROUTES, FRAMEWORK_NAME, FRAMEWORKS, PRIMARY } from "@/parser/adapters/taxonomy";

// What "/" shows to someone signed out; the proxy puts it there. Everything it
// says has to be something the product does, so a change there may need one here.

export const metadata: Metadata = {
  title: "Clewvia: a map of the code you didn't write",
  description: "Paste a public TypeScript or JavaScript repository and see its folders, files and imports as a map.",
};

const COLUMN = "mx-auto w-full max-w-[1140px] px-6";
const BESIDE = "grid items-center gap-12 lg:grid-cols-2 lg:gap-20";
const HEADING = "text-[clamp(1.625rem,1.2rem+1.8vw,2.5rem)] leading-[1.1] font-semibold tracking-[-0.025em] text-balance";
const TEXT = "text-base leading-relaxed text-ink-muted";
// A paragraph beside a figure, and one across a whole section.
const NARROW = `max-w-[46ch] ${TEXT}`;
const WIDE = `max-w-[64ch] ${TEXT}`;

const STEPS = [
  {
    name: "Fetch",
    text: "The repository's default branch is downloaded from GitHub, with no token and no access to your account.",
  },
  {
    name: "Parse",
    text: "The TypeScript and JavaScript in it is read for imports, re-exports, dynamic imports and require calls.",
  },
  {
    name: "Resolve",
    text: "Each import is followed to the file it names. One that can't be is left off the map and counted, with the reason.",
  },
  {
    name: "Explain",
    text: "A model labels files no convention names, and writes explanations when you ask. It never adds a line.",
  },
];

const REFUSALS = [
  {
    name: "Guess a connection",
    text: "A map that's ninety percent right is no use if you can't tell which ten percent is wrong. If an import can't be followed to a file, there's no line, and the map says how many are missing.",
  },
  {
    name: "Grade your code",
    text: "No scores, no severity, no issues found. Once there's a number, people argue with the number instead of reading the map.",
  },
  {
    name: "Let a model walk the map",
    text: "Ask a question and the model picks what to look up. The lookups are arithmetic over the parsed imports, and each one is listed above the answer.",
  },
  {
    name: "Show half a route",
    text: "If a route's method and full path can't both be read from the code, it isn't shown as a route. It's counted as not extracted.",
  },
  {
    name: "Open private repositories",
    text: "That would mean holding a token to your code. Signing in says who you are and nothing more.",
  },
  {
    name: "Read other languages",
    text: "TypeScript and JavaScript only. Getting one language right is the point.",
  },
];

function Section({ children }: { children: ReactNode }) {
  return (
    <section className="border-t border-line">
      <div className={`${COLUMN} py-20 md:py-32`}>{children}</div>
    </section>
  );
}

export default function LandingPage() {
  return (
    <>
      <header className="sticky top-0 z-10 border-b border-line bg-panel">
        <div className={`${COLUMN} flex h-12 items-center gap-3`}>
          <span className="font-mono text-sm font-semibold">clewvia</span>
          <div className="ml-auto flex items-center gap-3">
            <ThemeControl />
            <Link
              href="/sign-in"
              className="flex h-6 items-center rounded border border-line bg-raised px-2.5 text-xs whitespace-nowrap"
            >
              Sign in
            </Link>
          </div>
        </div>
      </header>

      <main>
        <div className={`${COLUMN} ${BESIDE} py-16 lg:min-h-[calc(100svh-6rem)]`}>
          <div className="min-w-0">
            <h1 className="text-[clamp(2.25rem,1.5rem+3vw,3.5rem)] leading-[1.06] font-semibold tracking-[-0.035em] text-balance">
              See the shape of code you didn&apos;t write
            </h1>
            <p className={`${NARROW} pt-6 pb-8`}>
              Paste a public TypeScript or JavaScript repository and get a map of it: folders as boxes, imports as the
              lines between them. Every line comes from parsing the code.
            </p>
            <div className="max-w-[30rem]">
              <RepositoryForm />
            </div>
          </div>
          <MapFigure />
        </div>

        <Section>
          <div className={BESIDE}>
            <div className="min-w-0">
              <h2 className={HEADING}>Pick a file and see what depends on it</h2>
              <div className="space-y-4 pt-6">
                <p className={NARROW}>
                  Open a folder and it becomes its files. Select one, and its lines take a colour:{" "}
                  <span className="text-incoming">green from the files that import it</span>,{" "}
                  <span className="text-outgoing">amber to the files it imports</span>.
                </p>
                <p className={NARROW}>
                  Blast radius lists what a change could reach, up to two imports away. Dependency chain lists what the
                  file needs, the same distance the other way.
                </p>
                <p className={NARROW}>
                  Ask for an explanation and get one written from that file and its real neighbours. Or ask the whole
                  repository a question and watch the answer being looked up.
                </p>
              </div>
            </div>
            <ReachFigure />
          </div>
        </Section>

        <Section>
          <div className={BESIDE}>
            <div className="min-w-0">
              <h2 className={HEADING}>The parser draws the map. The AI only describes it.</h2>
              <ol className="space-y-5 pt-8">
                {STEPS.map((step, i) => (
                  <li key={step.name} className="grid grid-cols-[1.25rem_minmax(0,1fr)] gap-x-3 text-base leading-relaxed">
                    <span aria-hidden className="text-ink-muted tabular-nums">
                      {i + 1}
                    </span>
                    <div>
                      <h3 className="font-medium">{step.name}</h3>
                      <p className={NARROW}>{step.text}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
            <ResolveFigure />
          </div>
        </Section>

        <Section>
          <h2 className={HEADING}>It knows four frameworks by their conventions</h2>
          <p className={`${WIDE} pt-6`}>
            A framework often says what a file is by its name or where it sits. Clewvia reads those conventions and
            colours the kinds of file you&apos;d open the repository to find. A repository built on anything else still
            gets its map, without these names.
          </p>
          {/* Read from the same lists the map uses, so the page can't claim a kind the map doesn't have. */}
          <ul className="mt-12 border-t border-line">
            {FRAMEWORKS.filter((framework) => framework !== "none").map((framework) => (
              <li
                key={framework}
                className="grid gap-x-8 gap-y-2 border-b border-line py-5 text-base md:grid-cols-[9rem_minmax(0,1fr)_18rem]"
              >
                <h3 className="font-medium">{FRAMEWORK_NAME[framework]}</h3>
                <ul className="flex flex-wrap gap-x-6 gap-y-1">
                  {PRIMARY[framework].map((role) => (
                    <li key={role} className="flex items-center gap-2">
                      <span aria-hidden className={`size-2 shrink-0 rounded-[1px] ${swatchClass(framework, role)}`} />
                      {categoryName(role)}
                    </li>
                  ))}
                </ul>
                <p className="text-ink-muted">
                  {EXTRACTS_ROUTES[framework] ? "Routes listed" : "Routes not listed: set up at runtime"}
                </p>
              </li>
            ))}
          </ul>
        </Section>

        <Section>
          <h2 className={HEADING}>What it won&apos;t do</h2>
          <dl className="grid gap-x-20 gap-y-10 pt-12 md:grid-cols-2">
            {REFUSALS.map((refusal) => (
              <div key={refusal.name}>
                <dt className="text-lg font-medium tracking-[-0.01em]">{refusal.name}</dt>
                <dd className={`${NARROW} pt-2`}>{refusal.text}</dd>
              </div>
            ))}
          </dl>
        </Section>
      </main>

      <footer className="border-t border-line">
        <div className={`${COLUMN} flex flex-wrap items-baseline gap-x-4 gap-y-1 py-8 text-ink-muted`}>
          <span className="font-mono text-xs">clewvia</span>
          <span>A dependency map of a public GitHub repository.</span>
        </div>
      </footer>
    </>
  );
}
