import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { mutation, query, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { actorOf, requireUser } from "./lib/auth";
import { enforce } from "./lib/policy";
import {
  assertCanRequest,
  assertToolFree,
  assertTransition,
  isOverdue,
  validateDateRange,
  type RequestStatus,
} from "./lib/domain";

const statusValidator = v.union(
  v.literal("approved"),
  v.literal("declined"),
  v.literal("returned"),
  v.literal("cancelled"),
);

/** The approved (still open) loan on a tool, if any. Overdue loans count: the tool is still out. */
async function activeLoan(ctx: QueryCtx, toolId: Id<"tools">, except?: Id<"requests">) {
  const approved = await ctx.db
    .query("requests")
    .withIndex("by_tool", (q) => q.eq("toolId", toolId))
    .filter((q) => q.eq(q.field("status"), "approved"))
    .collect();
  return approved.find((r) => r._id !== except) ?? null;
}

async function toRow(ctx: any, req: Doc<"requests">, actorId: string) {
  const [tool, owner, borrower] = await Promise.all([
    ctx.db.get(req.toolId),
    ctx.db.get(req.toolOwnerId),
    ctx.db.get(req.borrowerId),
  ]);
  const activity = await ctx.db
    .query("activity")
    .withIndex("by_request", (q: any) => q.eq("requestId", req._id))
    .collect();
  return {
    id: req._id,
    toolName: tool?.name ?? "(removed listing)",
    category: tool?.category ?? "other",
    ownerName: owner?.name ?? "Neighbour",
    borrowerName: borrower?.name ?? "Neighbour",
    startDate: req.startDate,
    endDate: req.endDate,
    status: req.status,
    overdue: isOverdue(
      {
        toolOwnerId: req.toolOwnerId,
        borrowerId: req.borrowerId,
        status: req.status,
        endDate: req.endDate,
      },
      Date.now(),
    ),
    isOwner: req.toolOwnerId === actorId,
    isBorrower: req.borrowerId === actorId,
    activity: activity
      .sort((a: any, b: any) => b.at - a.at)
      .slice(0, 5)
      .map((a: any) => ({ kind: a.kind, detail: a.detail, at: a.at })),
  };
}

export const create = mutation({
  args: {
    toolId: v.id("tools"),
    startDate: v.string(),
    endDate: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const tool = await ctx.db.get(args.toolId);
    if (!tool) throw new ConvexError("That listing no longer exists.");

    enforce(() => assertCanRequest(actorOf(user), { ownerId: tool.ownerId, removed: tool.removed }));
    enforce(() => validateDateRange(args.startDate, args.endDate));
    const onLoan = (await activeLoan(ctx, tool._id)) !== null;
    enforce(() => assertToolFree(onLoan));

    const requestId = await ctx.db.insert("requests", {
      toolId: tool._id,
      toolOwnerId: tool.ownerId,
      borrowerId: user._id,
      startDate: args.startDate,
      endDate: args.endDate,
      status: "pending",
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });

    // Fire-and-forget: the request is committed first, the automation is a side
    // effect that retries on its own. A notification failure never blocks a user.
    await ctx.scheduler.runAfter(0, internal.automation.notifyRequest, {
      requestId,
      event: "request_created",
    });
    return requestId;
  },
});

export const respond = mutation({
  args: { requestId: v.id("requests"), next: statusValidator },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const req = await ctx.db.get(args.requestId);
    if (!req) throw new ConvexError("That request no longer exists.");

    enforce(() =>
      assertTransition(
        actorOf(user),
        {
          toolOwnerId: req.toolOwnerId,
          borrowerId: req.borrowerId,
          status: req.status,
          endDate: req.endDate,
        },
        args.next as RequestStatus,
      ),
    );
    if (args.next === "approved") {
      // Two pending requests for the same tool: only one of them can become a loan.
      const onLoan = (await activeLoan(ctx, req.toolId, req._id)) !== null;
      enforce(() => assertToolFree(onLoan));
    }

    await ctx.db.patch(req._id, { status: args.next, updatedAt: Date.now() });
    await ctx.scheduler.runAfter(0, internal.automation.notifyRequest, {
      requestId: req._id,
      event: `request_${args.next}`,
    });
  },
});

export const mine = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const rows = await ctx.db
      .query("requests")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", user._id))
      .collect();
    const out = [];
    for (const row of rows) out.push(await toRow(ctx, row, user._id));
    return out.sort((a, b) => b.startDate.localeCompare(a.startDate));
  },
});

export const incoming = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const rows = await ctx.db
      .query("requests")
      .withIndex("by_tool_owner", (q) => q.eq("toolOwnerId", user._id))
      .collect();
    const out = [];
    for (const row of rows) out.push(await toRow(ctx, row, user._id));
    return out.sort((a, b) => b.startDate.localeCompare(a.startDate));
  },
});

export const allLoans = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    if (user.role !== "admin") throw new ConvexError("That action is for admins.");
    const rows = await ctx.db
      .query("requests")
      .withIndex("by_status", (q) => q.eq("status", "approved"))
      .collect();
    const out = [];
    for (const row of rows) out.push(await toRow(ctx, row, user._id));
    return out.sort((a, b) => a.endDate.localeCompare(b.endDate));
  },
});
