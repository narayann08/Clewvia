<p align="center">
  <img src=".github/readme/banner.webp" width="100%" alt="The top of the home page: the headline &quot;See the shape of code you didn't write&quot;, a box for a repository's address, and a map of an Express project under it">
</p>

<h1 align="center">Clewvia</h1>

<p align="center">
  Paste a public TypeScript or JavaScript repository and see it as a map:<br>
  what every file imports, what imports it, and what a change could reach.
</p>

<p align="center">
  <a href="https://clewvia.darbar.me"><b>clewvia.darbar.me</b></a> &nbsp;·&nbsp; <a href="https://clewvia.darbar.me/demo">Open a demo map, no account needed</a>
</p>

<p align="center">
  <a href="https://github.com/narayann08/Clewvia/actions/workflows/checks.yml"><img src="https://github.com/narayann08/Clewvia/actions/workflows/checks.yml/badge.svg?branch=main" alt="Status of the checks"></a>
</p>

<p align="center">
  <a href="#a-look-around">A look around</a> &nbsp;·&nbsp;
  <a href="#how-it-works">How it works</a> &nbsp;·&nbsp;
  <a href="#numbers">Numbers</a> &nbsp;·&nbsp;
  <a href="#run-it-yourself">Run it yourself</a> &nbsp;·&nbsp;
  <a href="#known-limits">Known limits</a>
</p>

Opening a codebase you didn't write starts with the same questions: what is this file, what depends on it, what breaks if it changes? Answering them by hand means reading imports one file at a time and keeping the results in your head. That stops working at about thirty files.

Clewvia reads the imports for you and draws them. It rests on one rule: **every line on the map is an import the parser followed to a file that's really there.** An import it can't follow gets no line. It's counted and listed, with the reason. A language model explains files and answers questions on top of that map, but it never adds anything to it.

The name comes from *clew*, a ball of thread, the kind unwound to find the way back out of a labyrinth.

## A look around

### The whole repository

Folders are boxes and imports are the lines between them. The bluer a folder, the more files elsewhere import it. Open one and it becomes its files. The left side picks out one kind of file at a time, and the right side says where to start reading: the files most others import, and the files nothing imports.

<img src=".github/readme/map.webp" width="100%" alt="The map of shadcn-ui/taxonomy: folders as boxes with curved lines between them, a list of file categories on the left, and on the right 131 files, 270 imports, 22 routes and the most depended on files">

### What a change could reach

Select a file and its lines take a colour: green from the files that import it, amber to the files it imports. **Blast radius** lists what imports it, then what imports those. **Dependency chain** walks the same two steps the other way. Both are arithmetic over the imports, so they appear at once. The address names the file, so a link opens the map with it selected.

<img src=".github/readme/blast-radius.webp" width="100%" alt="lib/auth.ts selected in shadcn-ui/taxonomy, with green lines from the folders that import it and a list of the 12 files in its blast radius">

### Ask and Explain

**Ask** answers a question by looking things up on the map, and shows each lookup above the answer. **Explain** describes a file or folder from its source and its real neighbours. Every explanation is checked for a path the model wasn't shown. A path in either one selects that file on the map.

<p align="center">
  <img src=".github/readme/ask.webp" width="49%" alt="The question &quot;Where is authentication handled?&quot;, the lookup it made, and an answer listing six files with their roles">
  <img src=".github/readme/explain.webp" width="49%" alt="An explanation of src/utils/pick.js, with the number of its lines, imports and importers above it">
</p>

### Pull requests

Give the map one of the repository's pull requests, by number or link. The files it changes are marked, and every file importing them, up to two imports away, is lit. A changed file that isn't on the map is listed with the reason.

<img src=".github/readme/pull-request.webp" width="100%" alt="Pull request 282 of node-express-boilerplate: two changed services, two files one import away and four files two imports away">

### What it couldn't follow

A map with holes in it looks as clean as a complete one, so the holes are written across the top.

<img src=".github/readme/not-followed.webp" width="100%" alt="The coverage banner: 97% of 283 imports followed to a file, and the 7 that weren't, each with its file, line and reason">

### On a phone

<img src=".github/readme/phones.webp" width="100%" alt="Three phone screens: the home page, the map of node-express-boilerplate, and a file selected on it">

<sub>These pictures show the app on 24 December 2026. The repositories are <a href="https://github.com/shadcn-ui/taxonomy">shadcn-ui/taxonomy</a> and <a href="https://github.com/hagopj13/node-express-boilerplate">hagopj13/node-express-boilerplate</a>.</sub>

## How it works

```mermaid
flowchart LR
    GH["GitHub<br/>public archive"]

    subgraph RUN["One analysis"]
        F["Fetch<br/>download and unpack"]
        S["Select<br/>choose the source files"]
        P["Parse<br/>follow every import"]
        L["Label<br/>files no convention names"]
        ST["Store"]
    end

    DB[("Supabase Postgres<br/>row-level security")]
    MAP["The map<br/>blast radius, insights"]
    AI["Ask and Explain"]
    G["Gemini"]

    GH --> F --> S --> P --> L --> ST --> DB
    L <--> G
    DB --> MAP
    DB --> AI
    AI <--> G
```

**The parser** takes a folder and returns files, imports and an account of everything it left out. It knows nothing about the web app or the database, so it also runs from a terminal. It reads `import`, `export … from`, `import()` and `require()`, and resolves them through path aliases, workspace packages and index files. Every import ends in exactly one of four places: a line on the map, a package outside the repository, a file that isn't source, or the list of ones it couldn't follow.

**Frameworks** are adapters beside the parser. Next.js, NestJS, Express and React each have conventions that say what a file is by its name or its place, and the map colours files by them. Next.js and NestJS routes are listed too, but only when the method and the full path can both be read from the code.

**The graph work** (folding folders, blast radius, import cycles, files nothing imports) is plain functions over a list of files and a list of imports. No model is involved.

**The model** has three jobs. It labels files no convention names, from a fixed list, and each one is shown as "labelled by AI". It explains a file when asked. And it answers questions with seven lookups that are tied to one map before it sees them. Explanations and labels are kept under a hash of everything they were made from, so the same question is never paid for twice.

**Who can see what** is decided by the database. A map belongs to a workspace, every table has row-level security on, and the policies compare each row with the workspace in the signed-in person's token. A page that forgot to check would still get nothing back. Daily limits are counted in the database as well, per person and per workspace.

### Built with

| Part | Tools |
|---|---|
| App | Next.js 16, React 19, TypeScript, Tailwind CSS 4 |
| Parser | ts-morph |
| Map | React Flow, dagre |
| Sign-in and workspaces | Clerk |
| Database and live progress | Supabase: Postgres, row-level security, Realtime |
| Ask, Explain and labels | Gemini, through the OpenAI SDK |
| Tracing and evals | LangSmith |

## Numbers

Every figure here was copied from one run on 17 December 2026, as printed. They describe what the parser found, not how good a repository's code is.

### Parsing

Each repository is pinned to one commit, so running `pnpm timing` again gives the same counts.

| Repository | Commit | Framework | Files | Imports inside | Followed | Not followed | Routes | Median time |
|---|---|---|---:|---:|---:|---:|---:|---:|
| hagopj13/node-express-boilerplate | 179ae84 | Express | 50 | 108 | 108 | 0 | – | 0.15 s |
| sahat/hackathon-starter | 8bfdc1a | Express | 57 | 63 | 62 | 1 | – | 0.30 s |
| parse-community/parse-server | f8dea76 | Express | 379 | 1,178 | 600 | 578 | – | 2.51 s |
| brocoders/nestjs-boilerplate | 9620f15 | NestJS | 173 | 429 | 429 | 0 | 0 (24 left out) | 0.36 s |
| shadcn-ui/taxonomy | 298a885 | Next.js | 131 | 283 | 276 | 7 | 22 (1 left out) | 0.25 s |
| pmndrs/zustand | e76346b | React | 52 | 90 | 89 | 1 | – | 0.21 s |
| bluesky-social/social-app | 9ff9fe7 | React | 2,509 | 14,365 | 13,600 | 765 | – | 9.22 s |

- **Imports inside** are the ones that point into the repository. Packages aren't counted.
- **Left out** are routes whose method or full path the code doesn't settle. A dash means the adapter doesn't read routes.
- **The time** is the median of 5 parses on an Intel Core i3-1220P laptop with 16 GB, Windows 11 and Node 22.14. It covers choosing the files and parsing them, not downloading. It moves with whatever else the laptop is doing: across earlier runs that day, social-app's median went from 5.06 s to 11.27 s.

### The model's side

| What is checked | Command | Model | Result |
|---|---|---|---|
| Labels: the model's role for files whose role a convention already settles | `pnpm eval:roles` | gemini-3.5-flash-lite | 66 of 69 right, across 5 repositories |
| Explanations: do they name a path the model wasn't shown? | `pnpm eval:paths` | gemini-3.5-flash | 9 of 9 name none |
| Ask: does it look things up instead of hedging? | `pnpm eval:agent` | gemini-3.5-flash-lite | 6 of 7 pass; it hedged on "where are payments handled?" |
| The current explanation prompt against the one before | `pnpm eval:prompts` | gemini-3.5-flash | Didn't finish: one explanation took over 60 seconds |

Explain has since moved to gemini-3.6-flash, and these haven't been run on it yet.

## Run it yourself

You need Node.js **22** and [pnpm](https://pnpm.io), and free accounts at [Clerk](https://clerk.com), [Supabase](https://supabase.com) and [Google AI Studio](https://aistudio.google.com) for a Gemini key.

**1. Install**

```bash
git clone https://github.com/narayann08/Clewvia.git
cd Clewvia
pnpm install
cp .env.example .env.local
```

**2. Clerk.** Copy its two keys into `.env.local`, then set these in its dashboard:

- **Organizations** on, with **Membership required** off.
- **Paths**: sign-in at `/sign-in` and sign-up at `/sign-up`, on the development host.
- **Sessions → Customize session token**: `{ "org_name": "{{org.name}}" }`
- **Integrations → Supabase** on.

**3. Supabase.** Copy the project's address and its two keys into `.env.local`. Under **Authentication → Third-party auth**, add Clerk with your instance's domain; without it every signed-in request is refused with `PGRST301`. Then apply the migrations in `supabase/migrations`:

```bash
npx supabase link
npx supabase db push
```

**4. Start it**, at `http://localhost:3000`

```bash
pnpm dev
```

It stops at once and names what's missing if a required variable is blank. [.env.example](.env.example) says what each one is for.

<details>
<summary><b>The parser on its own</b></summary>
<br>

It needs no keys, no database and no app running. Point it at any folder on your machine:

```bash
pnpm parse ../some-repository
pnpm parse ../some-repository --out result.json
```

It prints the files, the imports by kind, and everything it couldn't follow, with the reason.

</details>

<details>
<summary><b>Checks, timing and evals</b></summary>
<br>

```bash
pnpm types
pnpm lint
pnpm build
```

These three run on every push.

```bash
pnpm timing                     # parse the seven pinned repositories
pnpm timing pmndrs/zustand      # or only some of them

pnpm eval:roles                 # labels against conventions
pnpm eval:paths                 # recent explanations: any path the model wasn't shown?
pnpm eval:agent                 # seven questions to Ask, about five minutes
pnpm eval:prompts               # the current explanation prompt against the one before
```

- The evals need the LangSmith settings in `.env.local`, and stop without them. Their own calls go to a project called `clewvia-evals`.
- They spend the same Gemini allowance as the app. `eval:prompts` asks 18 questions, and the free tier allows 20 a day.
- Answers are kept in `temp/evals`, except `eval:agent`'s. Delete the folder to ask again.
- `eval:prompts` is judged by a model, so its score is an opinion. The other three are plain comparisons.

</details>

<details>
<summary><b>Daily limits and the demo</b></summary>
<br>

Both are set in the database, in SQL. Each day a workspace gets 10 analyses, 40 explanations, 20 questions and 60 pull requests. One person gets the same across all their workspaces, and all workspaces together get five times that. To change one:

```sql
update private.limits set per_workspace = 5 where kind = 'explanation';
```

One workspace can be the demo. Its maps, and the explanations already written for them, open at `/demo` without an account, read only:

```sql
insert into private.demo_workspace (org_id) values ('org_...');
```

</details>

<details>
<summary><b>What is where</b></summary>
<br>

```text
Clewvia/
├── app/                    # the pages, the server actions and the one API route, for Ask
├── components/
│   ├── map/                # the map, its side panels, Ask and Explain
│   ├── analyses/           # the dashboard and a run's progress
│   ├── landing/            # the home page and its figures
│   ├── live/               # progress as it happens, from the database
│   ├── site/               # headers, footer, sign-in frame, legal and error pages
│   └── ui/                 # buttons, icons, the theme, and the wording of a refusal
├── parser/                 # files in, imports out; no web framework and no database
│   ├── contract.ts         # the shape of its result: the file to read first
│   ├── walk.ts             # which files are read, and which are skipped
│   ├── imports.ts          # finding the imports in a file
│   ├── resolve.ts          # following each one to a file
│   └── adapters/           # what Next.js, NestJS, Express and React conventions say
├── lib/
│   ├── data/               # reading and writing the database as the signed-in person
│   ├── pipeline/           # one run: fetch, select, parse, label, store
│   ├── map/                # folding, layout, blast radius, insights
│   ├── explain/            # what the model is shown, and the check on what it wrote
│   ├── agent/              # Ask: the seven lookups and the loop around them
│   └── ai/                 # the one place a model client is made, and the cache
├── supabase/migrations/    # the tables, the policies and the limits
├── evals/                  # the checks on the model's answers
└── bench/                  # the parse timings
```

</details>

## Known limits

Where the map or an answer can be wrong or incomplete, and why it's left that way.

- **Public repositories only, TypeScript and JavaScript only.** Private ones would mean keeping a token to somebody's code.
- **Labels are sometimes wrong.** The model gets most conventional files right, but the files it's really asked about are harder. That's why each one says "labelled by AI".
- **Ask's wording can slip**, such as "15 imports" for a file that 15 others import. The facts come from the map's lookups; the sentences are the model's.
- **Ask doesn't read the code inside a file.** It knows paths, roles, imports and routes. What a file does is what Explain is for.
- **Every `.jsx` and `.tsx` file is a Component**, by React's naming convention, even a helper that renders nothing.
- **Express routes aren't listed.** They're put together at runtime, so the code alone doesn't settle them.
- **Next.js config is read as written.** If a plugin changes `basePath` or `pageExtensions` on the way, the map doesn't see it. A `next.config` that's a symbolic link counts as no config, and the banner lists it.
- **`import x = require("./b")`**, TypeScript's older form, isn't read or counted.
- **Files a repository leaves out of its archive** (`export-ignore` in `.gitattributes`) can't be seen, or counted.
- **Size.** A download over 200 MB, or 400 MB unpacked, is refused. A single file over 1 MB is skipped and counted.
- **The map appears after labelling finishes**, which can take up to two minutes on a large repository.

## License

The source code is under the [MIT License](LICENSE). The repositories in the pictures and tables belong to their own authors.
