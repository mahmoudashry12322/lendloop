import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

const requestStatus = v.union(
  v.literal("pending"),
  v.literal("approved"),
  v.literal("declined"),
  v.literal("returned"),
  v.literal("cancelled"),
);

export default defineSchema({
  users: defineTable({
    tokenIdentifier: v.string(), // Clerk subject, the identity Convex verifies
    name: v.string(),
    email: v.string(),
    role: v.union(v.literal("user"), v.literal("admin")),
    trustedLender: v.boolean(),
    createdAt: v.number(),
  })
    .index("by_token", ["tokenIdentifier"])
    .index("by_role", ["role"]),

  tools: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    category: v.string(),
    condition: v.string(),
    description: v.string(),
    removed: v.boolean(),
    createdAt: v.number(),
  })
    .index("by_owner", ["ownerId"])
    .index("by_category", ["category"]),

  requests: defineTable({
    toolId: v.id("tools"),
    toolOwnerId: v.id("users"),
    borrowerId: v.id("users"),
    startDate: v.string(), // YYYY-MM-DD, kept as a plain date: no timezone surprises
    endDate: v.string(),
    status: requestStatus,
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_tool", ["toolId"])
    .index("by_tool_owner", ["toolOwnerId"])
    .index("by_borrower", ["borrowerId"])
    .index("by_status", ["status"]),

  // Append-only automation trail. The unique idempotencyKey is enforced by the
  // mutation below (Convex mutations are serializable, so check-then-insert is safe).
  activity: defineTable({
    requestId: v.optional(v.id("requests")),
    kind: v.string(), // request_created | request_approved | reminder_sent | automation_error ...
    recipientId: v.optional(v.id("users")),
    detail: v.string(),
    idempotencyKey: v.string(),
    at: v.number(),
  })
    .index("by_idempotency_key", ["idempotencyKey"])
    .index("by_request", ["requestId"]),

  auditLog: defineTable({
    actorId: v.id("users"),
    action: v.string(),
    target: v.string(),
    at: v.number(),
  }).index("by_actor", ["actorId"]),
});
