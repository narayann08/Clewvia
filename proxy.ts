import { clerkMiddleware } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { RETURN_PARAM, returnUrl } from "@/lib/return-url";

// What "/" shows to someone signed out. Signed in, "/" is the dashboard.
const LANDING_PATH = "/landing";

// Paths reachable without a session: Clerk's own sign-in and sign-up pages,
// and the landing page with its privacy policy and terms.
// It's an allowlist, so a path that fails to match is treated as protected.
// Any mismatch sends someone to sign-in, or to "no such page", rather than
// letting them through.
const SIGN_IN_PATHS = ["/sign-in", "/sign-up"];
const DEMO_PATH = "/demo";
const PUBLIC_PATHS = [...SIGN_IN_PATHS, LANDING_PATH, DEMO_PATH, "/privacy", "/terms", "/robots.txt"];
// An analysis's page is reachable signed out because the demo's maps are seen
// there. Which analyses it shows is decided by the database's policies: the
// demo workspace's, and no other. The page's own actions are posted to the
// same address, and each one refuses a visitor anything that isn't stored.
const VISITOR_PATH = "/analyses/";
const ORG_SETUP_PATH = "/onboarding";
// What there is for someone signed in, so signing in is worth asking for. This
// lets nobody through: a path left out of it is refused all the same, as one
// that doesn't exist.
const MEMBER_PATHS = ["/", ORG_SETUP_PATH, "/start", "/api"];
// Nothing is here, so Next answers with app/not-found.tsx and a 404.
const NOWHERE = "/no-such-page";

function isUnder(pathname: string, path: string) {
  return pathname === path || pathname.startsWith(`${path}/`);
}

/** Where Clerk was asked to go after signing in, if it's on this site, or the dashboard. */
function signedInUrl(url: URL): URL {
  const home = new URL("/", url.origin);
  const asked = url.searchParams.get("redirect_url");
  if (asked === null || !URL.canParse(asked, home)) return home;
  const next = new URL(asked, home);
  return next.origin === home.origin && !SIGN_IN_PATHS.some((path) => isUnder(next.pathname, path)) ? next : home;
}

// Everything is decided from the session token before any page renders.
// Signed out: the landing page at "/", sign-in for what needs an account, and
// "no such page" for anything else, so a protected page's HTML is never sent.
// Signed in without an org: to /onboarding, which activates or creates one and
// then goes on to the page that was asked for.
// That makes "every rendered page has an org claim" true in one place. What
// a signed-in person may *read* is decided later by database policy, not here.
export default clerkMiddleware(async (auth, req) => {
  const { pathname } = req.nextUrl;
  // Someone already signed in has nothing to do there. Clerk's form would
  // send them on too, but only after its script has loaded in the browser.
  if (SIGN_IN_PATHS.some((path) => isUnder(pathname, path))) {
    const { isAuthenticated } = await auth();
    if (isAuthenticated) return NextResponse.redirect(signedInUrl(req.nextUrl));
    return;
  }
  if (PUBLIC_PATHS.some((path) => isUnder(pathname, path))) return;

  const { isAuthenticated, orgId, redirectToSignIn } = await auth();
  if (!isAuthenticated && pathname === "/") {
    return NextResponse.rewrite(new URL(LANDING_PATH, req.url));
  }
  if (!isAuthenticated && pathname.startsWith(VISITOR_PATH)) return;
  if (!isAuthenticated && !MEMBER_PATHS.some((path) => isUnder(pathname, path))) {
    return NextResponse.rewrite(new URL(NOWHERE, req.url));
  }
  if (!isAuthenticated) return redirectToSignIn({ returnBackUrl: req.url });

  const onOrgSetup = pathname === ORG_SETUP_PATH;
  if (!orgId && !onOrgSetup) {
    const setup = new URL(ORG_SETUP_PATH, req.url);
    setup.searchParams.set(RETURN_PARAM, pathname + req.nextUrl.search);
    return NextResponse.redirect(setup);
  }
  if (orgId && onOrgSetup) {
    return NextResponse.redirect(returnUrl(req.nextUrl));
  }
});

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
