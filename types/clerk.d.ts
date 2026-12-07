// Custom claim added in the Clerk dashboard under Sessions → Customize session
// token: { "org_name": "{{org.name}}" }. It puts the org's display name in the
// token, so the server can render it without asking Clerk. Clerk writes null
// when no org is active.
export {};

declare global {
  interface CustomJwtSessionClaims {
    org_name?: string | null;
  }
}
