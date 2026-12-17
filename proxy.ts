import { clerkMiddleware } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { RETURN_PARAM, returnUrl } from "@/lib/return-url";

// What "/" shows to someone signed out. Signed in, "/" is the dashboard.
const LANDING_PATH = "/landing";

// Paths reachable without a session: Clerk's own sign-in and sign-up pages,
// the landing page and its privacy policy and terms, and the lookups the agent
// calls, which nobody is signed in for. Those take a credential naming one
// analysis, and the database policies check it.
// It's an allowlist, so a path that fails to match is treated as protected.
// Any mismatch sends someone to sign-in rather than letting them through.
const SIGN_IN_PATHS = ["/sign-in", "/sign-up"];
const PUBLIC_PATHS = [...SIGN_IN_PATHS, LANDING_PATH, "/privacy", "/terms", "/api/agent"];
const ORG_SETUP_PATH = "/onboarding";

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
// Signed out: the landing page at "/", and sign-in for anything else, so a
// protected page's HTML is never sent.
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
