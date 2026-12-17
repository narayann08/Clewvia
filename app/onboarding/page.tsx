"use client";

import { useClerk, useUser } from "@clerk/nextjs";
import { isClerkAPIResponseError } from "@clerk/nextjs/errors";
import { useEffect, useRef, useState } from "react";
import { returnUrl } from "@/lib/return-url";

// The proxy sends any signed-in session without an org claim here. Clerk
// would otherwise ask a new user to create an organization, and the person
// should never be asked: this activates the first org they already belong to
// (an invitation they accepted, say), or creates one for them, then goes on to
// the page they asked for, such as the repository pasted on the landing page.

type User = NonNullable<ReturnType<typeof useUser>["user"]>;

function workspaceName(user: User): string {
  const who =
    user.firstName ?? user.username ?? user.primaryEmailAddress?.emailAddress.split("@")[0];
  return who ? `${who}'s workspace` : "Workspace";
}

function describe(error: unknown): string {
  if (isClerkAPIResponseError(error)) {
    return error.errors[0]?.longMessage ?? error.message;
  }
  return error instanceof Error ? error.message : String(error);
}

export default function OnboardingPage() {
  const clerk = useClerk();
  const { isLoaded, user } = useUser();
  const [failure, setFailure] = useState<string | null>(null);
  // Strict Mode runs effects twice in development; without this guard a new
  // user would end up with two organizations.
  const started = useRef(false);

  useEffect(() => {
    if (!isLoaded || !user || started.current) return;
    started.current = true;
    // Read now: once the org is active, the proxy may move this page on first.
    const destination = returnUrl(new URL(window.location.href));

    (async () => {
      const memberships = await user.getOrganizationMemberships({ pageSize: 1 });
      const organization =
        memberships.data[0]?.organization ??
        (await clerk.createOrganization({ name: workspaceName(user) }));
      await clerk.setActive({ organization: organization.id });
      // A full load, so the proxy reads the refreshed token that now carries the org.
      window.location.replace(destination);
    })().catch((error: unknown) => setFailure(describe(error)));
  }, [isLoaded, user, clerk]);

  return (
    <p className={`w-full max-w-sm rounded-2xl border border-line bg-panel p-6 leading-6 wrap-anywhere shadow-window ${failure ? "text-fail" : "text-ink"}`}>
      {failure ? `Couldn't open a workspace: ${failure}` : "Opening your workspace…"}
    </p>
  );
}
