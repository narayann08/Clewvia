# Clewvia

Reads a public GitHub repository and draws it as a dependency map. What it is
and why: `docs/project-doc.md`. Build phases: `docs/specs/`.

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

Explanations and labels come from Gemini, through its OpenAI-compatible
endpoint. To trace every call in LangSmith, also set these. Without them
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
- `eval:prompts` compares with a model as the judge, so its score is an opinion.
  It asks the app's model 18 questions, and the free tier allows 20 a day.
  A full run leaves Explain almost nothing until the limit resets.
  `--model <name>` uses another.
- `eval:agent` starts the agent itself, reading a pinned repository, so stop
  yours first. The app needn't be running. It asks seven questions, about 20
  calls of the agent's own model, and takes about five minutes. Nothing is kept:
  each run asks again.
- The evals' own calls are traced to the `clewvia-evals` project. Their answers
  are kept in `temp/evals`; delete it to ask again.

### Agent

Ask, on the map, needs the agent running: `npm run dev` in `clewvia-agent/`. It is
a separate project with its own packages and `.env`; see its README. Everything
else works without it. The app looks for it on `http://127.0.0.1:2024`; set
`AGENT_URL` in `.env.local` if it runs somewhere else, which has to be an `https` address.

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
