"use client";

import { OrganizationSwitcher, UserButton, useAuth } from "@clerk/nextjs";
import Link from "next/link";
import { FILLED } from "@/components/ui/button";

// The app bar's account corner. Signed in, the workspace and the person;
// signed out, which only happens on a demo map, a way to get an account.
// Decided in the browser, so the bar stays the same for every request and
// nothing waits on the session to draw it.

export function WorkspaceSwitcher() {
  const { isLoaded, isSignedIn } = useAuth();
  if (!isLoaded || !isSignedIn) return null;
  return (
    <OrganizationSwitcher
      hidePersonal
      // On a small phone a long name gives way to the buttons beside it.
      appearance={{ elements: { rootBox: { minWidth: 0 }, organizationSwitcherTrigger: { maxWidth: "100%" } } }}
      afterSelectOrganizationUrl="/"
      afterCreateOrganizationUrl="/"
      afterLeaveOrganizationUrl="/"
    />
  );
}

export function AccountControls() {
  const { isLoaded, isSignedIn } = useAuth();
  if (!isLoaded) return null;
  if (isSignedIn) return <UserButton />;
  return (
    <div className="flex items-center gap-3 text-[13px]">
      <Link href="/sign-in" className="rounded-sm font-medium text-ink-muted hover:text-ink">
        Sign in
      </Link>
      <Link href="/sign-up" className={FILLED}>
        Sign up
      </Link>
    </div>
  );
}
