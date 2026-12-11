/**
 * Pure domain logic for LendLoop.
 *
 * Deliberately dependency-free (no Convex imports, no Node built-ins) so the
 * exact same rules run in three places:
 *   1. Convex functions (the real backend)
 *   2. the local preview backend used for UI work without an account
 *   3. scripts/verify-flows.ts (the end-to-end check)
 *
 * Every authorization rule lives here or in the Convex function that calls it,
 * never in the React components.
 */

export type Role = "user" | "admin";
export type RequestStatus = "pending" | "approved" | "declined" | "returned" | "cancelled";

export interface Actor {
  userId: string;
  role: Role;
}

export interface ToolRef {
  ownerId: string;
  removed: boolean;
}

export interface RequestRef {
  toolOwnerId: string;
  borrowerId: string;
  status: RequestStatus;
  endDate: string;
}

export class PolicyError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = "PolicyError";
  }
}

export const CATEGORIES = [
  "power tools",
  "garden",
  "kitchen",
  "camping",
  "automotive",
  "other",
] as const;

export const CONDITIONS = ["new", "good", "fair", "worn"] as const;

export type Category = (typeof CATEGORIES)[number];
export type Condition = (typeof CONDITIONS)[number];

export function assertSignedIn(actor: Actor | null): Actor {
  if (!actor) throw new PolicyError("unauthenticated", "Sign in to lend or borrow.");
  return actor;
}

export function assertAdmin(actor: Actor): void {
  if (actor.role !== "admin") throw new PolicyError("forbidden", "That action is for admins.");
}

export function assertOwnsTool(actor: Actor, tool: ToolRef): void {
  if (tool.ownerId !== actor.userId) {
    throw new PolicyError("forbidden", "You can only change your own listings.");
  }
}

export function assertCanRequest(actor: Actor, tool: ToolRef): void {
  if (tool.removed) throw new PolicyError("gone", "That listing was removed.");
  if (tool.ownerId === actor.userId) {
    throw new PolicyError("invalid", "You cannot borrow your own tool.");
  }
}

/**
 * One active loan per tool: a tool that is out cannot be requested, and an owner
 * cannot approve a second request while the first loan is still open.
 */
export function assertToolFree(onLoan: boolean): void {
  if (onLoan) throw new PolicyError("unavailable", "That tool is on loan right now.");
}

/**
 * Who has to hear about a lifecycle event: the lender when a request arrives or
 * a borrower cancels, the borrower when the lender approves, declines or closes.
 */
export function notificationRecipient(event: string): "owner" | "borrower" {
  return event === "request_created" || event === "request_cancelled" ? "owner" : "borrower";
}

/**
 * Single source of truth for the request state machine.
 * pending  -> approved | declined   (tool owner only)
 * approved -> returned              (tool owner)
 * approved -> cancelled             (borrower)
 */
export function assertTransition(actor: Actor, req: RequestRef, next: RequestStatus): void {
  const isOwner = req.toolOwnerId === actor.userId;
  const isBorrower = req.borrowerId === actor.userId;

  if (req.status === "pending") {
    if (!isOwner) {
      throw new PolicyError("forbidden", "Only the owner of the tool can answer this request.");
    }
    if (next !== "approved" && next !== "declined") {
      throw new PolicyError("invalid_transition", `A pending request cannot become ${next}.`);
    }
    return;
  }

  if (req.status === "approved") {
    if (next === "returned") {
      if (!isOwner) throw new PolicyError("forbidden", "Only the lender can close a loan as returned.");
      return;
    }
    if (next === "cancelled") {
      if (!isBorrower) throw new PolicyError("forbidden", "Only the borrower can cancel their loan.");
      return;
    }
    throw new PolicyError("invalid_transition", `An approved loan cannot become ${next}.`);
  }

  throw new PolicyError("invalid_transition", `This request is already ${req.status}.`);
}

export function isOverdue(req: RequestRef, nowMs: number): boolean {
  if (req.status !== "approved") return false;
  const due = Date.parse(`${req.endDate}T23:59:59Z`);
  return Number.isFinite(due) && due < nowMs;
}

export function validateDateRange(startDate: string, endDate: string): void {
  const start = Date.parse(startDate);
  const end = Date.parse(endDate);
  if (!Number.isFinite(start) || !Number.isFinite(end)) {
    throw new PolicyError("invalid", "Pick a pickup date and a return date.");
  }
  if (end < start) throw new PolicyError("invalid", "The return date has to be on or after the pickup date.");
}

export interface ToolInput {
  name: string;
  category: string;
  condition: string;
  description: string;
}

export function validateToolInput(input: ToolInput): ToolInput {
  const name = input.name.trim();
  const description = input.description.trim();
  if (name.length < 2 || name.length > 80) {
    throw new PolicyError("invalid", "Give the tool a name between 2 and 80 characters.");
  }
  if (!CATEGORIES.includes(input.category as Category)) {
    throw new PolicyError("invalid", "Pick a category from the list.");
  }
  if (!CONDITIONS.includes(input.condition as Condition)) {
    throw new PolicyError("invalid", "Pick a condition from the list.");
  }
  if (description.length > 400) {
    throw new PolicyError("invalid", "Keep the description under 400 characters.");
  }
  return { name, category: input.category, condition: input.condition, description };
}

/** The only fields the public board is allowed to expose. */
export function publicToolFields(tool: { _id: string; name: string; category: string }) {
  return { id: tool._id, name: tool.name, category: tool.category };
}

// ---------------------------------------------------------------------------
// HMAC request signing (Web Crypto: available in the Convex V8 runtime and
// in Node 18+). Both directions of the n8n integration use this.
// ---------------------------------------------------------------------------

const encoder = new TextEncoder();

export const SIGNATURE_HEADERS = {
  timestamp: "x-lendloop-timestamp",
  signature: "x-lendloop-signature",
} as const;

/** Seconds of clock skew tolerated before a signed request is rejected. */
export const SIGNATURE_TOLERANCE_SECONDS = 300;

export async function hmacHex(secret: string, payload: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(payload));
  return Array.from(new Uint8Array(signature))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Length-independent comparison; avoids leaking a prefix match by timing. */
export function safeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Signature covers the timestamp as well, so a captured body cannot be replayed. */
export function signedPayload(timestamp: string, body: string): string {
  return `${timestamp}.${body}`;
}

export async function signBody(
  secret: string,
  body: string,
  nowMs: number = Date.now(),
): Promise<{ timestamp: string; signature: string }> {
  const timestamp = Math.floor(nowMs / 1000).toString();
  const signature = await hmacHex(secret, signedPayload(timestamp, body));
  return { timestamp, signature };
}

export async function verifyBody(
  secret: string,
  headers: { timestamp?: string | null; signature?: string | null },
  body: string,
  nowMs: number = Date.now(),
): Promise<{ ok: boolean; reason?: string }> {
  if (!secret) return { ok: false, reason: "missing_secret" };
  if (!headers.timestamp || !headers.signature) return { ok: false, reason: "missing_headers" };
  const ts = Number(headers.timestamp);
  if (!Number.isFinite(ts)) return { ok: false, reason: "bad_timestamp" };
  if (Math.abs(nowMs / 1000 - ts) > SIGNATURE_TOLERANCE_SECONDS) {
    return { ok: false, reason: "stale_timestamp" };
  }
  const expected = await hmacHex(secret, signedPayload(headers.timestamp, body));
  return safeEqualHex(expected, headers.signature.toLowerCase())
    ? { ok: true }
    : { ok: false, reason: "bad_signature" };
}

/**
 * Deterministic keys are what make retries safe: n8n can deliver the same
 * event twice and the second write-back is dropped instead of duplicated.
 */
export function idempotencyKey(parts: Array<string | number>): string {
  return parts.join(":");
}
