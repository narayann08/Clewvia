import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

const isPublicRoute = createRouteMatcher(["/sign-in(.*)", "/sign-up(.*)"]);
const isOrgSetupRoute = createRouteMatcher(["/onboarding"]);

// Everything is decided from the session token before any page renders.
// Signed out: straight to sign-in, so a protected page's HTML is never sent.
// Signed in without an org: to /onboarding, which activates or creates one.
// That makes "every rendered page has an org claim" true in one place.
export default clerkMiddleware(async (auth, req) => {
  if (isPublicRoute(req)) return;

  const { isAuthenticated, orgId, redirectToSignIn } = await auth();
  if (!isAuthenticated) return redirectToSignIn({ returnBackUrl: req.url });

  if (!orgId && !isOrgSetupRoute(req)) {
    return NextResponse.redirect(new URL("/onboarding", req.url));
  }
  if (orgId && isOrgSetupRoute(req)) {
    return NextResponse.redirect(new URL("/", req.url));
  }
});

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
