/**
 * In-memory backend for local UI work and the automated check.
 *
 * It is not a stub: it applies the same domain rules as the Convex functions
 * (convex/lib/domain.ts), keeps the same idempotent activity trail and emits the
 * same HMAC-signed n8n webhook. Only the storage and identity layer differ.
 */
import {
  PolicyError,
  assertAdmin,
  assertCanRequest,
  assertOwnsTool,
  assertToolFree,
  assertTransition,
  idempotencyKey,
  isOverdue,
  notificationRecipient,
  signBody,
  validateDateRange,
  validateToolInput,
  type Actor,
  type RequestStatus,
} from "../../convex/lib/domain";
import type { PublicTool, RequestRow, SessionUser, ToolCard, ToolInput } from "../types";

interface UserRow extends SessionUser {}
interface ToolRow {
  id: string;
  ownerId: string;
  name: string;
  category: string;
  condition: string;
  description: string;
  removed: boolean;
  createdAt: number;
}
interface RequestRowDb {
  id: string;
  toolId: string;
  toolOwnerId: string;
  borrowerId: string;
  startDate: string;
  endDate: string;
  status: RequestStatus;
  createdAt: number;
  updatedAt: number;
}
interface ActivityRow {
  id: string;
  requestId?: string;
  kind: string;
  recipientId?: string;
  detail: string;
  idempotencyKey: string;
  at: number;
}

const uid = (prefix: string) => `${prefix}_${Math.random().toString(36).slice(2, 10)}`;

function seed() {
  const now = Date.now();
  const day = 86_400_000;
  const users: UserRow[] = [
    { id: "u_amina", name: "Amina Fahmy", email: "amina@example.com", role: "user", trustedLender: true },
    { id: "u_youssef", name: "Youssef Adel", email: "youssef@example.com", role: "user", trustedLender: false },
    { id: "u_layla", name: "Layla Hany", email: "layla@example.com", role: "admin", trustedLender: false },
    { id: "u_omar", name: "Omar Sami", email: "omar@example.com", role: "user", trustedLender: false },
  ];
  const tools: ToolRow[] = [
    { id: "t_drill", ownerId: "u_amina", name: "Bosch hammer drill", category: "power tools", condition: "good", description: "Corded, SDS bits included.", removed: false, createdAt: now },
    { id: "t_ladder", ownerId: "u_omar", name: "Aluminium ladder 3m", category: "other", condition: "good", description: "Folds flat, fits in a car boot.", removed: false, createdAt: now },
    { id: "t_tent", ownerId: "u_youssef", name: "4-person camping tent", category: "camping", condition: "fair", description: "One pole repaired, still waterproof.", removed: false, createdAt: now },
    { id: "t_mixer", ownerId: "u_amina", name: "Stand mixer", category: "kitchen", condition: "new", description: "Bowl and whisk set.", removed: false, createdAt: now },
    { id: "t_hedge", ownerId: "u_omar", name: "Hedge trimmer", category: "garden", condition: "worn", description: "Petrol, a bit loud but works.", removed: false, createdAt: now },
    { id: "t_torque", ownerId: "u_youssef", name: "Torque wrench set", category: "automotive", condition: "good", description: "20-200 Nm with case.", removed: false, createdAt: now },
  ];
  const requests: RequestRowDb[] = [
    {
      id: "r_overdue",
      toolId: "t_drill",
      toolOwnerId: "u_amina",
      borrowerId: "u_youssef",
      startDate: new Date(now - 9 * day).toISOString().slice(0, 10),
      endDate: new Date(now - 2 * day).toISOString().slice(0, 10),
      status: "approved",
      createdAt: now - 9 * day,
      updatedAt: now - 9 * day,
    },
    {
      id: "r_pending",
      toolId: "t_ladder",
      toolOwnerId: "u_omar",
      borrowerId: "u_amina",
      startDate: new Date(now + 2 * day).toISOString().slice(0, 10),
      endDate: new Date(now + 4 * day).toISOString().slice(0, 10),
      status: "pending",
      createdAt: now - day,
      updatedAt: now - day,
    },
  ];
  const activity: ActivityRow[] = [
    { id: "a1", requestId: "r_overdue", kind: "notification_sent", detail: "n8n accepted request_created", idempotencyKey: "r_overdue:request_created:200", at: now - 9 * day },
    { id: "a2", requestId: "r_overdue", kind: "reminder_sent", detail: "Overdue reminder delivered to youssef@example.com", idempotencyKey: "r_overdue:reminder:" + new Date(now - 2 * day).toISOString().slice(0, 10), at: now - day },
  ];
  return { users, tools, requests, activity };
}

type State = ReturnType<typeof seed>;

// Survives dev-server hot reloads within one process.
const globalRef = globalThis as unknown as { __lendloopPreview?: State };
const db: State = (globalRef.__lendloopPreview ??= seed());

export function resetPreview() {
  const fresh = seed();
  db.users = fresh.users;
  db.tools = fresh.tools;
  db.requests = fresh.requests;
  db.activity = fresh.activity;
}

export function previewUsers(): SessionUser[] {
  return db.users;
}

export function userById(id: string): SessionUser | null {
  return db.users.find((u) => u.id === id) ?? null;
}

/** Out from approval until the loan is returned or cancelled, overdue included. */
function isAvailable(toolId: string): boolean {
  return !db.requests.some((r) => r.toolId === toolId && r.status === "approved");
}

function toCard(tool: ToolRow, actorId?: string): ToolCard {
  const owner = userById(tool.ownerId);
  return {
    id: tool.id,
    name: tool.name,
    category: tool.category,
    condition: tool.condition,
    description: tool.description,
    ownerName: owner?.name ?? "Neighbour",
    available: isAvailable(tool.id),
    removed: tool.removed,
    isMine: actorId === tool.ownerId,
  };
}

function toRow(req: RequestRowDb, actorId: string): RequestRow {
  const tool = db.tools.find((t) => t.id === req.toolId);
  const owner = userById(req.toolOwnerId);
  const borrower = userById(req.borrowerId);
  return {
    id: req.id,
    toolName: tool?.name ?? "(removed listing)",
    category: tool?.category ?? "other",
    ownerName: owner?.name ?? "Neighbour",
    borrowerName: borrower?.name ?? "Neighbour",
    startDate: req.startDate,
    endDate: req.endDate,
    status: req.status,
    overdue: isOverdue(
      { toolOwnerId: req.toolOwnerId, borrowerId: req.borrowerId, status: req.status, endDate: req.endDate },
      Date.now(),
    ),
    isOwner: req.toolOwnerId === actorId,
    isBorrower: req.borrowerId === actorId,
    activity: db.activity
      .filter((a) => a.requestId === req.id)
      .sort((a, b) => b.at - a.at)
      .slice(0, 5)
      .map((a) => ({ kind: a.kind, detail: a.detail, at: a.at })),
  };
}

export async function recordActivity(input: {
  requestId?: string;
  kind: string;
  recipientId?: string;
  detail: string;
  idempotencyKey: string;
  at?: number;
}): Promise<{ recorded: boolean }> {
  const existing = db.activity.find((a) => a.idempotencyKey === input.idempotencyKey);
  if (existing) return { recorded: false };
  db.activity.push({
    id: uid("a"),
    requestId: input.requestId,
    kind: input.kind,
    recipientId: input.recipientId,
    detail: input.detail,
    idempotencyKey: input.idempotencyKey,
    at: input.at ?? Date.now(),
  });
  return { recorded: true };
}

async function emitWebhook(event: string, req: RequestRowDb) {
  const secret = process.env.LENDLOOP_HMAC_SECRET;
  const url = process.env.N8N_REQUEST_WEBHOOK_URL;
  if (!secret || !url) {
    await recordActivity({
      requestId: req.id,
      kind: "automation_skipped",
      detail: "n8n webhook is not configured; event kept locally.",
      idempotencyKey: idempotencyKey([req.id, event, "skipped"]),
    });
    return;
  }
  const tool = db.tools.find((t) => t.id === req.toolId);
  const recipientId = notificationRecipient(event) === "owner" ? req.toolOwnerId : req.borrowerId;
  const recipient = userById(recipientId);
  const body = JSON.stringify({
    event,
    requestId: req.id,
    toolName: tool?.name ?? "a tool",
    category: tool?.category ?? "other",
    startDate: req.startDate,
    endDate: req.endDate,
    recipientEmail: recipient?.email ?? "",
    recipientName: recipient?.name ?? "Neighbour",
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
    await recordActivity({
      requestId: req.id,
      kind: res.ok ? "notification_sent" : "notification_failed",
      detail: res.ok ? `n8n accepted ${event}` : `n8n returned ${res.status}`,
      idempotencyKey: idempotencyKey([req.id, event, res.status]),
    });
  } catch (error) {
    await recordActivity({
      requestId: req.id,
      kind: "notification_failed",
      detail: `n8n unreachable: ${String(error).slice(0, 120)}`,
      idempotencyKey: idempotencyKey([req.id, event, "unreachable"]),
    });
  }
}

export const previewStore = {
  listPublic(): PublicTool[] {
    return db.tools
      .filter((t) => !t.removed && isAvailable(t.id))
      .map((t) => ({ id: t.id, name: t.name, category: t.category }))
      .sort((a, b) => a.name.localeCompare(b.name));
  },

  list(actor: Actor, category?: string): ToolCard[] {
    return db.tools
      .filter((t) => !t.removed && (!category || t.category === category))
      .map((t) => toCard(t, actor.userId))
      .sort((a, b) => Number(b.available) - Number(a.available) || a.name.localeCompare(b.name));
  },

  mine(actor: Actor): ToolCard[] {
    return db.tools.filter((t) => t.ownerId === actor.userId).map((t) => toCard(t, actor.userId));
  },

  createTool(actor: Actor, input: ToolInput) {
    const clean = validateToolInput(input);
    db.tools.push({
      id: uid("t"),
      ownerId: actor.userId,
      ...clean,
      removed: false,
      createdAt: Date.now(),
    });
  },

  updateTool(actor: Actor, toolId: string, input: ToolInput) {
    const tool = db.tools.find((t) => t.id === toolId);
    if (!tool) throw new PolicyError("gone", "That listing no longer exists.");
    assertOwnsTool(actor, { ownerId: tool.ownerId, removed: tool.removed });
    Object.assign(tool, validateToolInput(input));
  },

  removeTool(actor: Actor, toolId: string) {
    const tool = db.tools.find((t) => t.id === toolId);
    if (!tool) return;
    if (actor.role !== "admin") assertOwnsTool(actor, { ownerId: tool.ownerId, removed: tool.removed });
    tool.removed = true;
  },

  myRequests(actor: Actor): RequestRow[] {
    return db.requests
      .filter((r) => r.borrowerId === actor.userId)
      .map((r) => toRow(r, actor.userId))
      .sort((a, b) => b.startDate.localeCompare(a.startDate));
  },

  incoming(actor: Actor): RequestRow[] {
    return db.requests
      .filter((r) => r.toolOwnerId === actor.userId)
      .map((r) => toRow(r, actor.userId))
      .sort((a, b) => b.startDate.localeCompare(a.startDate));
  },

  async createRequest(actor: Actor, toolId: string, startDate: string, endDate: string) {
    const tool = db.tools.find((t) => t.id === toolId);
    if (!tool) throw new PolicyError("gone", "That listing no longer exists.");
    assertCanRequest(actor, { ownerId: tool.ownerId, removed: tool.removed });
    validateDateRange(startDate, endDate);
    assertToolFree(!isAvailable(tool.id));
    const req: RequestRowDb = {
      id: uid("r"),
      toolId: tool.id,
      toolOwnerId: tool.ownerId,
      borrowerId: actor.userId,
      startDate,
      endDate,
      status: "pending",
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    db.requests.push(req);
    await emitWebhook("request_created", req);
  },

  async respond(actor: Actor, requestId: string, next: RequestStatus) {
    const req = db.requests.find((r) => r.id === requestId);
    if (!req) throw new PolicyError("gone", "That request no longer exists.");
    assertTransition(
      actor,
      { toolOwnerId: req.toolOwnerId, borrowerId: req.borrowerId, status: req.status, endDate: req.endDate },
      next,
    );
    if (next === "approved") {
      const onLoan = db.requests.some((r) => r.toolId === req.toolId && r.status === "approved" && r.id !== req.id);
      assertToolFree(onLoan);
    }
    req.status = next;
    req.updatedAt = Date.now();
    await emitWebhook(`request_${next}`, req);
  },

  allLoans(actor: Actor): RequestRow[] {
    assertAdmin(actor);
    return db.requests
      .filter((r) => r.status === "approved")
      .map((r) => toRow(r, actor.userId))
      .sort((a, b) => a.endDate.localeCompare(b.endDate));
  },

  listUsers(actor: Actor): SessionUser[] {
    assertAdmin(actor);
    return [...db.users].sort((a, b) => a.name.localeCompare(b.name));
  },

  setTrusted(actor: Actor, userId: string, trusted: boolean) {
    assertAdmin(actor);
    const target = db.users.find((u) => u.id === userId);
    if (!target) throw new PolicyError("gone", "No such user.");
    target.trustedLender = trusted;
  },

  /** Same shape the Convex HTTP endpoint returns to n8n. */
  overdueLoans(now = Date.now()) {
    return db.requests
      .filter((r) => r.status === "approved" && Date.parse(`${r.endDate}T23:59:59Z`) < now)
      .map((r) => {
        const tool = db.tools.find((t) => t.id === r.toolId);
        const borrower = userById(r.borrowerId);
        return {
          requestId: r.id,
          borrowerId: r.borrowerId,
          toolName: tool?.name ?? "a tool",
          endDate: r.endDate,
          borrowerEmail: borrower?.email ?? "",
          borrowerName: borrower?.name ?? "Neighbour",
          idempotencyKey: idempotencyKey([r.id, "reminder", r.endDate]),
        };
      });
  },

  recordActivity,
};
