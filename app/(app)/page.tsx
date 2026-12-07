import { auth } from "@clerk/nextjs/server";

// Reading the token is per-request, and there is no useful page without it,
// so this route renders on the server with the org already in the HTML
// rather than streaming a placeholder first.
export const instant = false;

export default async function WorkspacePage() {
  const { orgId, orgRole, sessionClaims } = await auth();
  if (!orgId) {
    // The proxy sends org-less sessions to /onboarding, so this is a bug.
    throw new Error("Workspace rendered without an organization claim.");
  }
  // Absent until the org_name claim is configured in Clerk (see types/clerk.d.ts).
  const orgName = sessionClaims?.org_name;

  return (
    <dl className="grid w-fit grid-cols-[auto_auto] gap-x-4 gap-y-1 p-4">
      {orgName && (
        <>
          <dt className="text-ink-muted">Organization</dt>
          <dd>{orgName}</dd>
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
