import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AppWindow } from "@/components/landing/app-window";
import {
  AskPanel,
  DependedFigure,
  EvalsFigure,
  ExplainPanel,
  KindsFigure,
  ModelWrote,
  ParserFound,
  ParsedFigure,
  PullRequestFigure,
  ReachFigure,
  ResolveFigure,
} from "@/components/landing/figures";
import { RepositoryForm } from "@/components/landing/repository-form";
import { Reveal } from "@/components/landing/reveal";
import {
  ArrowIcon,
  CodeIcon,
  DownloadIcon,
  FileIcon,
  GaugeIcon,
  ListIcon,
  LockIcon,
  LooseEndIcon,
  RouteIcon,
  SpeechIcon,
  TiedIcon,
} from "@/components/icons";
import { COLUMN, SECTIONS, SiteFooter, SiteHeader } from "@/components/site";
import { categoryName, swatchClass } from "@/lib/map/categories";
import { EXTRACTS_ROUTES, FRAMEWORK_NAME, FRAMEWORKS, PRIMARY, type Framework } from "@/parser/adapters/taxonomy";

// What "/" shows to someone signed out; the proxy puts it there. Everything it
// says has to be something the product does, so a change there may need one here.

export const metadata: Metadata = {
  title: "Clewvia: a map of the code you didn't write",
  description:
    "Paste a public TypeScript or JavaScript repository and see its folders, files and imports as a map. Then ask about it, and have any file explained from what's really around it.",
};

const HEADING = "text-[clamp(1.875rem,1.25rem+2.2vw,2.75rem)] leading-[1.08] font-semibold tracking-[-0.02em] text-balance";
const TEXT = "text-base leading-relaxed text-ink-muted";
const CARD = "rounded-2xl border border-line bg-panel";
const CARD_HEADING = "text-xl leading-7 font-semibold";

/** What each side does, in the one place the page sets them next to each other. */
const SIDES = [
  {
    name: "The parser",
    says: "Draws the map",
    example: "Reads every import, and lists what it found for each file.",
    figure: <ParserFound />,
    facts: [
      { Icon: TiedIcon, text: "Every line is an import it followed to a file that's really there" },
      { Icon: LooseEndIcon, text: "An import it can't follow gets no line. It's counted, with the reason" },
      { Icon: CodeIcon, text: "Kinds of file come from a framework's own conventions, not from a guess" },
    ],
  },
  {
    name: "The AI",
    says: "Reads the map",
    example: "Is handed that list with the source, and writes from it.",
    figure: <ModelWrote />,
    facts: [
      { Icon: SpeechIcon, text: "Explains a file from its source and the files really around it" },
      { Icon: ListIcon, text: "Answers questions by looking things up on the map, and shows each lookup" },
      { Icon: FileIcon, text: "Labels files no convention names, and the map says which labels are its" },
    ],
  },
];

const STEPS = [
  {
    Icon: DownloadIcon,
    name: "Fetch",
    text: "The repository's default branch is downloaded from GitHub, with no token and no access to your account.",
  },
  {
    Icon: CodeIcon,
    name: "Parse",
    text: "The TypeScript and JavaScript in it is read for imports, re-exports, dynamic imports and require calls.",
  },
  {
    Icon: TiedIcon,
    name: "Resolve",
    text: "Each import is followed to the file it names. One that can't be is left off the map and counted, with the reason.",
  },
  {
    Icon: SpeechIcon,
    name: "Explain",
    text: "A model labels files no convention names, and writes explanations when you ask. It never adds a line.",
  },
];

/** A name each framework's own convention gives away, and what about it does. */
const CONVENTION: Record<Exclude<Framework, "none">, { example: string; by: string }> = {
  nextjs: { example: "app/blog/page.tsx", by: "its place in app/" },
  nestjs: { example: "users.controller.ts", by: "its suffix" },
  express: { example: "services/user.service.js", by: "its folder" },
  react: { example: "useSession.ts", by: "its name" },
};

const REFUSALS = [
  {
    Icon: LooseEndIcon,
    name: "Guess a connection",
    text: "A map that's ninety percent right is no use if you can't tell which ten percent is wrong. If an import can't be followed to a file, there's no line, and the map says how many are missing.",
  },
  {
    Icon: GaugeIcon,
    name: "Grade your code",
    text: "No scores, no severity, no issues found. Once there's a number, people argue with the number instead of reading the map.",
  },
  {
    Icon: ListIcon,
    name: "Let a model walk the map",
    text: "Ask a question and the model picks what to look up. The lookups are arithmetic over the parsed imports, and each one is listed above the answer.",
  },
  {
    Icon: RouteIcon,
    name: "Show half a route",
    text: "If a route's method and full path can't both be read from the code, it isn't shown as a route. It's counted as not extracted.",
  },
  {
    Icon: LockIcon,
    name: "Open private repositories",
    text: "That would mean holding a token to your code. Signing in says who you are and nothing more.",
  },
  {
    Icon: FileIcon,
    name: "Read other languages",
    text: "TypeScript and JavaScript only. Getting one language right is the point.",
  },
];

function Section({ id, children }: { id: string; children: ReactNode }) {
  return (
    // Clear of the header when it's jumped to.
    <section id={id} className="scroll-mt-16 border-t border-line">
      <div className={`${COLUMN} py-16 md:py-28`}>{children}</div>
    </section>
  );
}

/** A section's name, what it says, and a sentence on it, from the left edge. */
function Intro({ label, title, children }: { label: string; title: ReactNode; children?: ReactNode }) {
  return (
    <div className="max-w-[720px]">
      <p className="text-[15px] font-medium text-ink-muted">{label}</p>
      <h2 className={`pt-3 ${HEADING}`}>{title}</h2>
      {children && <p className={`max-w-[60ch] pt-5 ${TEXT}`}>{children}</p>}
    </div>
  );
}

/** One feature: words on one side, the app's own pane on the other. */
function Feature({
  id,
  label,
  title,
  text,
  points,
  figure,
  flip = false,
}: {
  id: string;
  label: string;
  title: string;
  text: string;
  points: string[];
  figure: ReactNode;
  flip?: boolean;
}) {
  return (
    <div
      id={id}
      className={`grid scroll-mt-24 items-center gap-x-16 gap-y-10 ${
        flip ? "lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)]" : "lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]"
      }`}
    >
      <div className={flip ? "lg:order-2" : ""}>
        <p className="text-[15px] font-medium text-ink-muted">{label}</p>
        <h3 className="pt-3 text-[clamp(1.625rem,1.2rem+1.4vw,2.25rem)] leading-[1.12] font-semibold tracking-[-0.015em] text-balance">
          {title}
        </h3>
        <p className={`max-w-[46ch] pt-4 ${TEXT}`}>{text}</p>
        <ul className="space-y-2 pt-6">
          {points.map((point) => (
            <li key={point} className="flex gap-3 leading-6">
              <span aria-hidden className="mt-3 h-px w-4 shrink-0 bg-ink-muted/60" />
              {point}
            </li>
          ))}
        </ul>
      </div>
      <Reveal>{figure}</Reveal>
    </div>
  );
}

export default function LandingPage() {
  return (
    <>
      <SiteHeader sections={SECTIONS} />

      <main>
        <section className="overflow-hidden">
          <div className="mx-auto max-w-[1000px] px-6 pt-16 text-center md:pt-24">
            {/* The newest thing it does, one click from the top. */}
            <a
              href="#pull-requests"
              className="rise inline-flex h-8 items-center gap-2 rounded-full border border-line bg-panel px-3.5 text-[13px] font-medium text-ink-muted transition-colors hover:text-ink"
            >
              <span aria-hidden className="size-1.5 rounded-full bg-incoming" />
              {/* One flex item, so the gap doesn't open before the colon. */}
              <span>
                Now with pull requests<span className="max-sm:hidden">: see what a change reaches</span>
              </span>
              <ArrowIcon />
            </a>
            <h1 className="rise pt-6 text-[clamp(2.75rem,1.1rem+5vw,4.75rem)] leading-[1.04] font-semibold tracking-[-0.035em] text-balance">
              See the shape of code <span className="block text-accent">you didn&apos;t write</span>
            </h1>
            <p className="rise mx-auto max-w-[38em] pt-6 text-[18px] leading-relaxed text-ink-muted [animation-delay:80ms]">
              Paste a public TypeScript or JavaScript repository. A parser turns its imports into a map you can open folder
              by folder, then AI explains any file and answers your questions, using only what the parser found.
            </p>
            <div className="rise mx-auto max-w-[660px] pt-8 text-left [animation-delay:160ms]">
              <RepositoryForm centred />
            </div>
            <a
              href="#map"
              className="rise mt-2 inline-flex h-8 items-center gap-1.5 font-medium text-ink-muted transition-colors [animation-delay:160ms] hover:text-ink"
            >
              See a sample map
              <ArrowIcon className="size-4 rotate-90" />
            </a>
          </div>
          <div id="map" className={`${COLUMN} rise scroll-mt-20 pt-10 pb-20 md:pb-28 [animation-delay:240ms]`}>
            <AppWindow />
          </div>
        </section>

        <Section id="different">
          <Intro label="Why it's different" title="The parser draws the map. The AI only reads it">
            Asked to describe a codebase, a model fills gaps with something plausible. Here it doesn&apos;t get the
            chance: every line comes from an import the parser followed, and the AI works on top of that map, held to it.
          </Intro>
          {/* One file, followed across the hand-off: left is what the parser
              found, right is what the model wrote when given only that. */}
          <div className={`${CARD} relative mt-12 grid grid-cols-[minmax(0,1fr)] lg:grid-cols-2`}>
            <span
              aria-hidden
              className="absolute top-1/2 left-1/2 z-1 hidden size-10 -translate-1/2 items-center justify-center rounded-full border border-line bg-panel text-ink-muted lg:flex"
            >
              <ArrowIcon />
            </span>
            {SIDES.map((side, i) => (
              <div key={side.name} className={`p-6 md:p-8 ${i > 0 ? "border-line max-lg:border-t lg:border-l" : ""}`}>
                <p className="flex items-baseline justify-between gap-4">
                  <span className={CARD_HEADING}>{side.name}</span>
                  <span className="font-mono text-[12px] text-ink-muted">{side.says}</span>
                </p>
                <p className={`pt-2 pb-6 ${TEXT}`}>{side.example}</p>
                <Reveal>{side.figure}</Reveal>
                <ul className="mt-6 divide-y divide-line border-t border-line">
                  {side.facts.map(({ Icon, text }) => (
                    <li key={text} className="flex gap-3 py-4 leading-6 last:pb-0">
                      <Icon className="mt-1 size-4 shrink-0 text-ink-muted" />
                      {text}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </Section>

        <section id="ask" className="scroll-mt-16 border-t border-line">
          <div className={`${COLUMN} space-y-24 py-16 md:space-y-32 md:py-28`}>
            <Feature
              id="ask-a-question"
              label="Ask"
              title="Ask the repository a question in words"
              text="The model picks what to look up on the map, and every lookup is listed above the answer it led to. A path in the answer selects that file on the map."
              points={[
                "Looks up paths, roles, imports, routes and what a change could reach",
                "Says when a lookup failed or came back cut short, and leaves that part unanswered",
                "Doesn't know what the code inside a file does: that's what Explain is for",
              ]}
              figure={<AskPanel />}
            />
            <Feature
              id="explain"
              flip
              label="Explain"
              title="Have any file or folder explained"
              text="A model writes it from the file's source and the files that really import it or are imported by it. It's told never to name a file it wasn't given, and each explanation is checked for one."
              points={[
                "Kept, so the next person to open it reads the same words",
                "Says when the file has changed since it was written",
                "Every path in it selects that file on the map",
              ]}
              figure={<ExplainPanel />}
            />
          </div>
        </section>

        <Section id="what">
          <Intro label="On the map" title="Pick a file and see what depends on it">
            Open a folder and it becomes its files. Select one, and its lines take a colour:{" "}
            <span className="text-incoming">green from the files that import it</span>,{" "}
            <span className="text-outgoing">amber to the files it imports</span>.
          </Intro>

          <div className={`${CARD} mt-12 p-6 md:p-8`}>
            <h3 className={CARD_HEADING}>What a change could reach</h3>
            <p className={`max-w-[64ch] pt-2 pb-8 ${TEXT}`}>
              Blast radius lists the files that import this one, then the files that import those. Dependency chain lists
              what it needs, the same two steps the other way.
            </p>
            <Reveal>
              <ReachFigure />
            </Reveal>
          </div>

          <div className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[repeat(2,minmax(0,1fr))]">
            <div className={`${CARD} flex flex-col p-6 md:p-8`}>
              <h3 className={CARD_HEADING}>Where to start reading</h3>
              <p className={`max-w-[46ch] pt-2 pb-8 ${TEXT}`}>
                With nothing selected, the pane lists the files most others import, and the files nothing imports.
              </p>
              <Reveal>
                <DependedFigure />
              </Reveal>
            </div>
            <div className={`${CARD} flex flex-col p-6 md:p-8`}>
              <h3 className={CARD_HEADING}>One kind of file at a time</h3>
              <p className={`max-w-[46ch] pt-2 pb-8 ${TEXT}`}>
                Pick a kind beside the map and the folders holding it stay lit, each saying how many of its files match.
              </p>
              <Reveal>
                <KindsFigure />
              </Reveal>
            </div>
          </div>
        </Section>

        <Section id="pull-requests">
          <Intro label="Pull requests" title="Paste a pull request and see what it reaches">
            Give the map one of the repository&apos;s pull requests, by number or link. The files it changes are marked,
            and every file importing them, up to two imports away, is lit. A changed file the map doesn&apos;t have is
            listed with the reason, never placed.
          </Intro>
          <div className="mt-12">
            <Reveal>
              <PullRequestFigure />
            </Reveal>
          </div>
          <p className={`max-w-[64ch] pt-6 ${TEXT}`}>
            The reach comes from the map as analysed, not from the diff. When the pull request is based on another commit,
            the page says so, with both. Ask can look it up too, and Explain writes what it changes in plain words.
          </p>
        </Section>

        <Section id="how">
          <Intro label="How it works" title="From a repository address to a map in four steps" />
          <ol className="mt-12 grid border-t border-line sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map(({ Icon, name, text }, i) => (
              <li key={name} className="border-line py-6 max-lg:border-b sm:pr-8 lg:not-first:border-l lg:not-first:pl-8">
                <p className="flex items-center gap-3">
                  <span className="font-mono text-[12px] text-ink-muted">0{i + 1}</span>
                  <Icon className="size-4 text-ink-muted" />
                  <span className="text-lg font-semibold">{name}</span>
                </p>
                <p className={`pt-3 ${TEXT}`}>{text}</p>
              </li>
            ))}
          </ol>
          <div className={`${CARD} mt-10 grid items-center gap-x-16 gap-y-8 p-6 md:p-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]`}>
            <div>
              <h3 className={CARD_HEADING}>A line is an import that was followed</h3>
              <p className={`max-w-[46ch] pt-2 ${TEXT}`}>
                Three of these name a file that&apos;s there, so each gets its line. The fourth could name any file until it
                runs, so it&apos;s left as a loose end and counted.
              </p>
            </div>
            <Reveal>
              <ResolveFigure />
            </Reveal>
          </div>
        </Section>

        <Section id="frameworks">
          <Intro label="Frameworks" title="It knows four frameworks by their conventions">
            A framework often says what a file is by its name or where it sits. Clewvia reads those conventions and
            colours the kinds of file you&apos;d open the repository to find. A repository built on anything else still gets
            its map, without these names.
          </Intro>
          {/* Read from the same lists the map uses, so the page can't claim a kind the map doesn't have. */}
          <ul className={`${CARD} mt-12 divide-y divide-line`}>
            {FRAMEWORKS.filter((framework) => framework !== "none").map((framework) => (
              <li
                key={framework}
                className="grid items-center gap-x-8 gap-y-3 px-6 py-5 md:px-8 lg:grid-cols-[6rem_minmax(0,1fr)_18rem_13rem]"
              >
                <h3 className="text-lg font-semibold">{FRAMEWORK_NAME[framework]}</h3>
                <ul className="flex flex-wrap gap-x-5 gap-y-1 text-[15px]">
                  {PRIMARY[framework].map((role) => (
                    <li key={role} className="flex items-center gap-2">
                      <span aria-hidden className={`size-2.5 shrink-0 rounded-[3px] ${swatchClass(framework, role)}`} />
                      {categoryName(role)}
                    </li>
                  ))}
                </ul>
                <p className="leading-5 text-ink-muted">
                  <span className="font-mono text-[13px] wrap-anywhere text-ink">{CONVENTION[framework].example}</span>
                  <br />
                  known by {CONVENTION[framework].by}
                </p>
                <p className="leading-5 text-ink-muted">
                  {EXTRACTS_ROUTES[framework] ? "Routes listed" : "Routes not listed: they're put together at runtime"}
                </p>
              </li>
            ))}
          </ul>
        </Section>

        <Section id="numbers">
          <Intro label="Numbers" title="Seven public repositories, parsed and counted">
            Each repository is pinned to one commit, so running it again gives the same counts. The model&apos;s side is
            checked by evals, run on the models the app uses. Every figure is one run, copied as it came out.
          </Intro>
          <div className="mt-12 grid items-start gap-4 lg:grid-cols-[minmax(0,8fr)_minmax(0,4fr)]">
            <Reveal>
              <ParsedFigure />
            </Reveal>
            <Reveal>
              <EvalsFigure />
            </Reveal>
          </div>
        </Section>

        <Section id="limits">
          <Intro label="Limits" title="What it won&apos;t do" />
          <dl className="mt-12 grid gap-x-16 border-t border-line md:grid-cols-2">
            {REFUSALS.map(({ Icon, name, text }) => (
              <div key={name} className="flex gap-4 border-b border-line py-6">
                <Icon className="mt-1 size-4 shrink-0 text-ink-muted" />
                <div>
                  <dt className="text-lg leading-7 font-semibold">{name}</dt>
                  <dd className={`pt-1 ${TEXT}`}>{text}</dd>
                </div>
              </div>
            ))}
          </dl>
        </Section>

        <section aria-labelledby="start" className="border-t border-line">
          <div className={`${COLUMN} py-20 md:py-28`}>
            <div className="mx-auto max-w-[680px] text-center">
              <h2 id="start" className={HEADING}>
                Map the repository you&apos;re about to open
              </h2>
              <p className={`${TEXT} pt-3 pb-8`}>The map is kept, so anyone in your workspace can open it later.</p>
              <div className="text-left">
                <RepositoryForm centred />
              </div>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter sections={SECTIONS} />
    </>
  );
}
