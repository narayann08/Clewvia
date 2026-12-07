import { auth } from "@clerk/nextjs/server";

// Reading the token is per-request, and there is no useful page without it,
// so this route renders on the server with the org already in the HTML
// rather than streaming a placeholder first.
export const instant = false;

export default async function WorkspacePage() {
  const { orgId, orgSlug, orgRole } = await auth();
  if (!orgId) {
    // The proxy sends org-less sessions to /onboarding, so this is a bug.
    throw new Error("Workspace rendered without an organization claim.");
  }

  return (
    <dl className="grid w-fit grid-cols-[auto_auto] gap-x-4 gap-y-1 p-4">
      {orgSlug && (
        <>
          <dt className="text-ink-muted">Organization</dt>
          <dd className="font-mono">{orgSlug}</dd>
        </>
      )}
      <dt className="text-ink-muted">Organization ID</dt>
      <dd className="font-mono">{orgId}</dd>
      {orgRole && (
        <>
          <dt className="text-ink-muted">Role</dt>
          <dd className="font-mono">{orgRole}</dd>
        </>
      )}
    </dl>
  );
}
