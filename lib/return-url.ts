// Where someone was going when /onboarding interrupted them. The proxy puts it
// on the URL, and both the page and the proxy read it back.

export const RETURN_PARAM = "return_to";

/**
 * The page to go on to from this /onboarding URL, or the dashboard. Anyone can
 * write the URL, so only an address on this same site is followed.
 */
export function returnUrl(onboarding: URL): URL {
  const home = new URL("/", onboarding.origin);
  const asked = onboarding.searchParams.get(RETURN_PARAM);
  if (asked === null || !URL.canParse(asked, home)) return home;
  const url = new URL(asked, home);
  return url.origin === home.origin && url.pathname !== onboarding.pathname ? url : home;
}
