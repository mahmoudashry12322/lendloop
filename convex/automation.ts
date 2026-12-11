import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { idempotencyKey, notificationRecipient, signBody } from "./lib/domain";

/**
 * Records an automation event exactly once per idempotency key.
 * Convex mutations are serializable, so the check-then-insert below cannot race:
 * a retried n8n delivery finds the existing row and returns it untouched.
 */
export const recordActivity = internalMutation({
  args: {
    requestId: v.optional(v.id("requests")),
    kind: v.string(),
    recipientId: v.optional(v.id("users")),
    detail: v.string(),
    idempotencyKey: v.string(),
    at: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("activity")
      .withIndex("by_idempotency_key", (q) => q.eq("idempotencyKey", args.idempotencyKey))
      .unique();
    if (existing) return { recorded: false, id: existing._id };

    const id = await ctx.db.insert("activity", {
      requestId: args.requestId,
      kind: args.kind,
      recipientId: args.recipientId,
      detail: args.detail,
      idempotencyKey: args.idempotencyKey,
      at: args.at ?? Date.now(),
    });
    return { recorded: true, id };
  },
});

/**
 * Sends the request lifecycle event to n8n.
 * Payload is deliberately minimal: the tool name, dates and the one recipient
 * address the notification needs. No user ids, no free-text descriptions.
 */
export const notifyRequest = internalAction({
  args: {
    requestId: v.id("requests"),
    event: v.string(),
  },
  handler: async (ctx, args) => {
    const secret = process.env.LENDLOOP_HMAC_SECRET;
    const url = process.env.N8N_REQUEST_WEBHOOK_URL;
    if (!secret || !url) {
      await ctx.runMutation(internal.automation.recordActivity, {
        requestId: args.requestId,
        kind: "automation_skipped",
        detail: "n8n webhook is not configured; event kept locally.",
        idempotencyKey: idempotencyKey([args.requestId, args.event, "skipped"]),
      });
      return;
    }

    const context = await ctx.runQuery(internal.automation.requestContext, {
      requestId: args.requestId,
      event: args.event,
    });
    if (!context) return;

    const body = JSON.stringify({
      event: args.event,
      requestId: args.requestId,
      toolName: context.toolName,
      category: context.category,
      startDate: context.startDate,
      endDate: context.endDate,
      recipientEmail: context.recipientEmail,
      recipientName: context.recipientName,
    });

    const { timestamp, signature } = await signBody(secret, body);

    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-lendloop-timestamp": timestamp,
          "x-lendloop-signature": signature,
        },
        body,
      });
      await ctx.runMutation(internal.automation.recordActivity, {
        requestId: args.requestId,
        kind: res.ok ? "notification_sent" : "notification_failed",
        detail: res.ok ? `n8n accepted ${args.event}` : `n8n returned ${res.status}`,
        idempotencyKey: idempotencyKey([args.requestId, args.event, res.status]),
      });
    } catch (error) {
      // Never silent: the failure lands in the loan's activity trail.
      await ctx.runMutation(internal.automation.recordActivity, {
        requestId: args.requestId,
        kind: "notification_failed",
        detail: `n8n unreachable: ${String(error).slice(0, 120)}`,
        idempotencyKey: idempotencyKey([args.requestId, args.event, "unreachable"]),
      });
    }
  },
});

export const requestContext = internalQuery({
  args: { requestId: v.id("requests"), event: v.string() },
  handler: async (ctx, args) => {
    const req = await ctx.db.get(args.requestId);
    if (!req) return null;
    const tool = await ctx.db.get(req.toolId);
    // A new or cancelled request goes to the lender; approve/decline/return to the borrower.
    const recipientId = notificationRecipient(args.event) === "owner" ? req.toolOwnerId : req.borrowerId;
    const recipient = await ctx.db.get(recipientId);
    return {
      toolName: tool?.name ?? "a tool",
      category: tool?.category ?? "other",
      startDate: req.startDate,
      endDate: req.endDate,
      recipientEmail: recipient?.email ?? "",
      recipientName: recipient?.name ?? "Neighbour",
    };
  },
});

/** The daily sweep target: approved loans past their return date. */
export const overdueLoans = internalQuery({
  args: { today: v.string() },
  handler: async (ctx, args) => {
    const approved = await ctx.db
      .query("requests")
      .withIndex("by_status", (q) => q.eq("status", "approved"))
      .collect();

    const out = [];
    for (const req of approved) {
      if (req.endDate >= args.today) continue;
      const tool = await ctx.db.get(req.toolId);
      const borrower = await ctx.db.get(req.borrowerId);
      out.push({
        requestId: req._id as Id<"requests">,
        borrowerId: req.borrowerId as Id<"users">,
        toolName: tool?.name ?? "a tool",
        endDate: req.endDate,
        borrowerEmail: borrower?.email ?? "",
        borrowerName: borrower?.name ?? "Neighbour",
        // Same loan + same due date = same reminder, however many times n8n retries.
        idempotencyKey: idempotencyKey([req._id, "reminder", req.endDate]),
      });
    }
    return out;
  },
});
