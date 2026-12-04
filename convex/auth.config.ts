import type { AuthConfig } from "convex/server";

/**
 * Convex validates Clerk-issued JWTs against this issuer. The domain is the
 * Clerk "Frontend API URL" and is set per deployment with
 * `npx convex env set CLERK_JWT_ISSUER_DOMAIN https://<your-app>.clerk.accounts.dev`.
 */
export default {
  providers: [
    {
      domain: process.env.CLERK_JWT_ISSUER_DOMAIN!,
      applicationID: "convex",
    },
  ],
} satisfies AuthConfig;
