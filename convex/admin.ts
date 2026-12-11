import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireUser } from "./lib/auth";
import { assertAdmin } from "./lib/domain";
import { enforce } from "./lib/policy";

export const listUsers = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    enforce(() => assertAdmin({ userId: me._id, role: me.role }));
    const users = await ctx.db.query("users").collect();
    return users
      .map((u) => ({
        id: u._id,
        name: u.name,
        email: u.email,
        role: u.role,
        trustedLender: u.trustedLender,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  },
});

export const setTrustedLender = mutation({
  args: { userId: v.id("users"), trusted: v.boolean() },
  handler: async (ctx, args) => {
    const me = await requireUser(ctx);
    enforce(() => assertAdmin({ userId: me._id, role: me.role }));
    const target = await ctx.db.get(args.userId);
    if (!target) throw new ConvexError("No such user.");
    await ctx.db.patch(target._id, { trustedLender: args.trusted });
    await ctx.db.insert("auditLog", {
      actorId: me._id,
      action: args.trusted ? "admin.trust_lender" : "admin.untrust_lender",
      target: target._id,
      at: Date.now(),
    });
  },
});
