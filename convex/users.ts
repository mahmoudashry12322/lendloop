import { mutation, query } from "./_generated/server";
import { currentUser } from "./lib/auth";

/** The signed-in user, or null. Used by the app shell. */
export const me = query({
  args: {},
  handler: async (ctx) => {
    const user = await currentUser(ctx);
    if (!user) return null;
    return {
      id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      trustedLender: user.trustedLender,
    };
  },
});

/**
 * Called once after Clerk sign-in. The identity is read from the verified JWT,
 * never from arguments, so a client cannot claim someone else's account or role.
 */
export const sync = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;

    const existing = await ctx.db
      .query("users")
      .withIndex("by_token", (q) => q.eq("tokenIdentifier", identity.tokenIdentifier))
      .unique();

    const name = identity.name ?? identity.email?.split("@")[0] ?? "Neighbour";
    const email = identity.email ?? "";

    if (existing) {
      if (existing.name !== name || existing.email !== email) {
        await ctx.db.patch(existing._id, { name, email });
      }
      return existing._id;
    }

    // First account ever created becomes the admin so a fresh deployment is usable.
    const anyUser = await ctx.db.query("users").first();
    return await ctx.db.insert("users", {
      tokenIdentifier: identity.tokenIdentifier,
      name,
      email,
      role: anyUser ? "user" : "admin",
      trustedLender: false,
      createdAt: Date.now(),
    });
  },
});
