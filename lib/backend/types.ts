import type { Actor, PublicTool, RequestRow, RequestStatus, SessionUser, ToolCard, ToolInput } from "../types";

/** The contract both backends implement (Convex in production, in-memory in preview). */
export interface Backend {
  me(): Promise<SessionUser | null>;
  listPublicTools(): Promise<PublicTool[]>;
  listTools(actor: Actor, category?: string): Promise<ToolCard[]>;
  myListings(actor: Actor): Promise<ToolCard[]>;
  createTool(actor: Actor, input: ToolInput): Promise<void>;
  updateTool(actor: Actor, toolId: string, input: ToolInput): Promise<void>;
  removeTool(actor: Actor, toolId: string): Promise<void>;
  myRequests(actor: Actor): Promise<RequestRow[]>;
  incomingRequests(actor: Actor): Promise<RequestRow[]>;
  createRequest(actor: Actor, toolId: string, startDate: string, endDate: string): Promise<void>;
  respond(actor: Actor, requestId: string, next: RequestStatus): Promise<void>;
  allLoans(actor: Actor): Promise<RequestRow[]>;
  listUsers(actor: Actor): Promise<SessionUser[]>;
  setTrustedLender(actor: Actor, userId: string, trusted: boolean): Promise<void>;
}
