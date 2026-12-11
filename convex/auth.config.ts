// Convex trusts the JWT that Clerk issues for the "convex" template.
// CLERK_JWT_ISSUER_DOMAIN is set on the Convex deployment (`npx convex env set`).
export default {
  providers: [
    {
      domain: process.env.CLERK_JWT_ISSUER_DOMAIN,
      applicationID: "convex",
    },
  ],
};
