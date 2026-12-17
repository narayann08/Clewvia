# Clewvia

Reads a public GitHub repository and draws it as a dependency map. What it is
and why: `docs/project-doc.md`. Build phases: `docs/specs/`.

## Known limits

Where the map or an answer can be wrong, and why it's left that way.

- **Roles a model suggests are sometimes wrong.** On files whose role a
  convention already settles, it gave the right one 66 times out of 69
  (`eval:roles`), and it's likely worse on the files it's really asked about.
  It's a model's guess, so the file's Kind says "labelled by AI".
- **Ask's wording can slip**, such as "15 imports" for a file that 15 others
  import, and when "that" could mean several files it only sometimes says which
  it picked. The facts come from the map's own lookups; the sentences are the
  model's.
- **Every `.jsx` and `.tsx` file is a Component**, because that's React's
  naming convention. A helper in a `.tsx` file that renders nothing gets the role
  too. Telling the two apart from the code isn't small or certain.
- **A `next.config` that is a symbolic link counts as no config.** The app
  doesn't write links out of the downloaded archive, so `basePath` and
  `pageExtensions` are taken as Next's defaults. The coverage banner lists the
  link as never unpacked. Following it would mean passing the archive's links
  to the parser.
- **A config wrapped in a plugin**, as in `withMDX({ ... })`, is read from what
  the repository passes in. A plugin that changes `basePath` or
  `pageExtensions` on the way to Next isn't seen. Refusing every wrapped config
  would leave most Next repositories with no pages at all.
- **The map appears only after labelling finishes**, up to two minutes on a
  large repository, because the labels are saved with the graph in one write.
- **Every organization shares one Gemini key**, and so its daily limit. The
  evals use it too.

## Numbers

Every figure here came out of one run, copied as printed. They describe what
the parser found in each repository, not how good that repository's code is.

### Parsing

```bash
pnpm timing                     # every repository below
pnpm timing pmndrs/zustand      # one or more of them
```

Each repository is pinned to the commit its default branch was at on
2026-12-17, so the counts never change. Running it again gives the same counts;
a change in one means the parser changed. The app analyses a repository's
current head, so a row matches the app for as long as that repository hasn't
moved on: the commit is on the run's page.

**Files** are the map's nodes. **Imports inside** are the imports that point
into the repository, and **Followed** and **Not followed** split them the way
the map's coverage banner does. **Routes** are the routes on the map, and
**Left out** are route declarations the adapter saw but whose method or full
path the code doesn't settle. The Express adapter doesn't read routes at all,
so it shows 0 for both. Time covers choosing the files and parsing them, the
same two steps the app runs, not downloading.

Last run on 2026-12-17: an Intel Core i3-1220P laptop (12 threads, 16 GB),
Windows 11, Node 22.14.0. Each time is the median of 5 parses, with the
fastest and slowest beside it. Times depend on the machine and what else it's
doing: across earlier runs that day, bluesky-social/social-app's median ranged
from 5.06s to 11.27s.

| Repository                        | Commit  | Adapter | Files | Imports inside | Followed | Not followed | Routes | Left out | Median s |    Range s |
| --------------------------------- | ------- | ------- | ----: | -------------: | -------: | -----------: | -----: | -------: | -------: | ---------: |
| hagopj13/node-express-boilerplate | 179ae84 | express |    50 |            108 |      108 |            0 |      0 |        0 |     0.15 |  0.10–0.33 |
| sahat/hackathon-starter           | 8bfdc1a | express |    57 |             63 |       62 |            1 |      0 |        0 |     0.30 |  0.27–0.44 |
| parse-community/parse-server      | f8dea76 | express |   379 |          1,178 |      600 |          578 |      0 |        0 |     2.51 |  2.36–3.53 |
| brocoders/nestjs-boilerplate      | 9620f15 | nestjs  |   173 |            429 |      429 |            0 |      0 |       24 |     0.36 |  0.28–0.41 |
| shadcn-ui/taxonomy                | 298a885 | nextjs  |   131 |            283 |      276 |            7 |     22 |        1 |     0.25 |  0.23–0.30 |
| pmndrs/zustand                    | e76346b | react   |    52 |             90 |       89 |            1 |      0 |        0 |     0.21 |  0.19–0.26 |
| bluesky-social/social-app         | 9ff9fe7 | react   | 2,509 |         14,365 |   13,600 |          765 |      0 |        0 |     9.22 | 5.17–10.73 |

### Evals

Each run once on 2026-12-17, against Clewvia at commit 261187f (this phase
added no code they run). They use the models the app uses. They spend the
shared Gemini key's daily limit, so they aren't run on every push, and the
figures below are copied in by hand. Answers are kept in `temp/evals` under the
prompt, the file's text and the model, so a changed prompt is asked afresh;
where a run used a kept answer, its output says so.

| Eval | Command | Model | Result |
| --- | --- | --- | --- |
| Role accuracy | `pnpm eval:roles` | gemini-3.5-flash-lite | 66 of 69 files given their convention's role (95.7%), across 5 repositories |
| Invented paths | `pnpm eval:paths` | gemini-3.5-flash (checks the app's own explanations; no model call) | 9 of 9 explanations from the last 30 days name no path the model wasn't shown |
| Explanation prompt | `pnpm eval:prompts` | gemini-3.5-flash, judged by gemini-3.1-flash-lite | Didn't finish: Gemini took over 60 seconds on one explanation, so no result |
| Ask's agent | `pnpm eval:agent` | gemini-3.5-flash-lite | 6 of 7 answers pass; it hedged on "where are payments handled?" |

## Setup

```bash
pnpm install
pnpm dev
```

### `.env.local`

`next dev`, `next build` and `next start` refuse to boot if any of these is
missing or blank (`lib/env.ts`).

```
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=
CLERK_SECRET_KEY=
NEXT_PUBLIC_CLERK_SIGN_IN_URL=/sign-in
NEXT_PUBLIC_CLERK_SIGN_UP_URL=/sign-up
NEXT_PUBLIC_CLERK_SIGN_IN_FALLBACK_REDIRECT_URL=/
NEXT_PUBLIC_CLERK_SIGN_UP_FALLBACK_REDIRECT_URL=/
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
SUPABASE_SECRET_KEY=
GEMINI_API_KEY=
```

Explanations, labels and Ask's answers come from Gemini, through its
OpenAI-compatible endpoint. To trace every call in LangSmith, also set these. Without them
everything still works, and the Explanation tab says it isn't traced.

```
LANGSMITH_TRACING=true
LANGSMITH_API_KEY=
LANGSMITH_PROJECT=
```

### Evals

They need the LangSmith settings above, and stop without them.

```bash
pnpm eval:paths      # recent explanations: did any name a path the model wasn't shown?
pnpm eval:roles      # the model's role for files whose role a convention already settles
pnpm eval:prompts    # the current explanation prompt against the retired one
pnpm eval:agent      # does the agent look things up instead of hedging, and not talk about how it works?
```

- `eval:paths` takes `--days <n>` (30 by default), and `--splice <path>` to put
  a made-up path in an explanation and see it caught. The app also scores each
  new explanation as it's written, as `no_invented_paths` on its trace.
  `--drop answer` or `--drop shown` takes that part out of a copy of the latest
  trace, and the check has to stop, saying what the trace lacks.
- `eval:prompts` compares with a model as the judge, so its score is an opinion.
  It asks the app's model 18 questions, and the free tier allows 20 a day.
  A full run leaves Explain almost nothing until the limit resets.
  `--model <name>` uses another. A name with a slash, such as
  `models/gemini-3.5-flash-lite`, works: Gemini answers as that name, and its
  answers are kept apart from the same model's under its short name.
- To see `eval:prompts` stop on an answer it can't keep: rename `temp/evals`,
  put an empty file called `evals` in its place, and run
  `pnpm eval:prompts --model gemini-3.5-flash-lite`. It costs one call. Put the
  folder back afterwards.
- Every model call checks that the model that answered is the one asked for,
  and stops if not, since the name asked for is the one kept with the answer.
- `eval:agent` runs the app's agent on a pinned repository held in memory. The
  app needn't be running. It asks seven questions, about 20 calls of Ask's
  model, and takes about five minutes. Nothing is kept: each run asks again.
- The evals' own calls are traced to the `clewvia-evals` project. Their answers
  are kept in `temp/evals`; delete it to ask again.

### Ask

Ask runs inside the app, in the request that answers the question, so there's
nothing else to start. Each question is one trace in LangSmith, with its model
calls and lookups inside it. Its lookups read the analysis through the asker's
own session, and each person's conversation about a map is kept in the
`conversations` table, which only they can read.

### Database

The schema is the files in `supabase/migrations`, applied in order, each under
its own version (the Supabase MCP's `apply_migration`, or `supabase db push`).
Never change the schema in the dashboard. After a migration, regenerate
`types/database.ts` from the live schema.

`supabase/seed.sql` adds demo analyses to two Clerk organizations. Run it in the
SQL editor; on a different Clerk instance, swap in your own organization ids
first.

### Dashboard settings the code relies on

None of these are visible in the code, and each one breaks something quietly
if it's missing.

**Clerk**

- **Organizations** on, with **Membership required off**. Otherwise Clerk
  shows new users its own "create organization" form; `/onboarding` is what
  puts them in one without asking.
- **Paths**: sign-in and sign-up on the development host at `/sign-in` and
  `/sign-up`, so invitation emails land on this app's login page.
- **Sessions → Customize session token**, claims:
  `{ "org_name": "{{org.name}}" }`. Lets the server render the org's name
  from the token without calling Clerk.
- **Integrations → Supabase** on. Adds `role: "authenticated"` to the token.

**Supabase**

- **Authentication → Third-party auth**: Clerk added, with this Clerk
  instance's domain. Without it every request carrying a Clerk token is
  rejected with `PGRST301`.
