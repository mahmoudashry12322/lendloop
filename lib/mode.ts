/**
 * Live mode needs Clerk *and* Convex. A half-configured environment (Clerk keys
 * without a Convex URL) used to sign people in with Clerk while reading users
 * from the preview store, which never knows them: every visit bounced back to
 * /sign-in. Now it is all three or preview mode.
 *
 * Kept in its own module so middleware can import it without pulling in
 * next/headers or the preview store.
 */
export const clerkEnabled = Boolean(
  process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY &&
    process.env.CLERK_SECRET_KEY &&
    process.env.NEXT_PUBLIC_CONVEX_URL,
);
