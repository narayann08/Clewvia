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
