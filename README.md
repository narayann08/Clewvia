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
```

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
