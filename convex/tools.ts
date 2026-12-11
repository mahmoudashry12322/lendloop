import { ConvexError, v } from "convex/values";
import { mutation, query, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { actorOf, requireUser } from "./lib/auth";
import { enforce } from "./lib/policy";
import {
  PolicyError,
  assertOwnsTool,
  publicToolFields,
  validateToolInput,
  type ToolRef,
} from "./lib/domain";

/**
 * A tool is out from the moment its owner approves a loan until the loan is
 * marked returned or cancelled — including when it is overdue, because an
 * overdue tool is still in someone else's garage.
 */
async function isAvailable(ctx: QueryCtx, toolId: Id<"tools">): Promise<boolean> {
  const active = await ctx.db
    .query("requests")
    .withIndex("by_tool", (q) => q.eq("toolId", toolId))
    .filter((q) => q.eq(q.field("status"), "approved"))
    .first();
  return active === null;
}

function toCard(tool: Doc<"tools">, ownerName: string, available: boolean, actorId?: string) {
  return {
    id: tool._id,
    name: tool.name,
    category: tool.category,
    condition: tool.condition,
    description: tool.description,
    ownerName,
    available,
    removed: tool.removed,
    isMine: actorId === tool.ownerId,
  };
}

/** Public board: name + category only, no owner details, no descriptions. */
export const listPublic = query({
  args: {},
  handler: async (ctx) => {
    const tools = await ctx.db.query("tools").collect();
    const visible = [];
    for (const tool of tools) {
      if (tool.removed) continue;
      if (await isAvailable(ctx, tool._id)) visible.push(publicToolFields(tool));
    }
    return visible.sort((a, b) => a.name.localeCompare(b.name));
  },
});

export const list = query({
  args: { category: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const tools = args.category
      ? await ctx.db
          .query("tools")
          .withIndex("by_category", (q) => q.eq("category", args.category!))
          .collect()
      : await ctx.db.query("tools").collect();

    const cards = [];
    for (const tool of tools) {
      if (tool.removed) continue;
      const owner = await ctx.db.get(tool.ownerId);
      cards.push(toCard(tool, owner?.name ?? "Neighbour", await isAvailable(ctx, tool._id), user._id));
    }
    return cards.sort((a, b) => Number(b.available) - Number(a.available) || a.name.localeCompare(b.name));
  },
});

export const mine = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", user._id))
      .collect();
    const cards = [];
    for (const tool of tools) {
      cards.push(toCard(tool, user.name, await isAvailable(ctx, tool._id), user._id));
    }
    return cards;
  },
});

export const create = mutation({
  args: {
    name: v.string(),
    category: v.string(),
    condition: v.string(),
    description: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const input = enforce(() => validateToolInput(args));
    return await ctx.db.insert("tools", {
      ownerId: user._id,
      ...input,
      removed: false,
      createdAt: Date.now(),
    });
  },
});

export const update = mutation({
  args: {
    toolId: v.id("tools"),
    name: v.string(),
    category: v.string(),
    condition: v.string(),
    description: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const tool = await ctx.db.get(args.toolId);
    if (!tool) throw new ConvexError("That listing no longer exists.");
    const ref: ToolRef = { ownerId: tool.ownerId, removed: tool.removed };
    enforce(() => assertOwnsTool(actorOf(user), ref)); // enforced here, not in the UI
    const input = enforce(() => validateToolInput(args));
    await ctx.db.patch(tool._id, input);
  },
});

export const remove = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const tool = await ctx.db.get(args.toolId);
    if (!tool) return;
    const actor = actorOf(user);
    if (actor.role !== "admin") {
      enforce(() => assertOwnsTool(actor, { ownerId: tool.ownerId, removed: tool.removed }));
    }
    await ctx.db.patch(tool._id, { removed: true });
    await ctx.db.insert("auditLog", {
      actorId: user._id,
      action: actor.role === "admin" ? "admin.remove_listing" : "tool.remove",
      target: tool._id,
      at: Date.now(),
    });
  },
});

export { PolicyError };
