import type { Backend } from "./types";

/**
 * Server-side Convex client.
 *
 * Calls go through Convex's documented HTTP API (POST /api/query and
 * /api/mutation) with the Clerk JWT as a bearer token, which keeps every
 * authorization decision inside the Convex functions: the browser never talks to
 * Convex directly and no rule is re-implemented on the client.
 */
async function call<T>(kind: "query" | "mutation", path: string, args: Record<string, unknown>): Promise<T> {
  const { auth } = await import("@clerk/nextjs/server");
  const { getToken } = await auth();
  const token = await getToken({ template: "convex" });

  const url = process.env.NEXT_PUBLIC_CONVEX_URL;
  if (!url) throw new Error("NEXT_PUBLIC_CONVEX_URL is not set");

  const res = await fetch(`${url}/api/${kind}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ path, args, format: "json" }),
    cache: "no-store",
  });

  const payload = await res.json();
  if (payload.status !== "success") {
    const message = String(payload.errorMessage ?? "Request failed");
    throw new Error(message.replace(/^\[.*?\]\s*/, ""));
  }
  return payload.value as T;
}

export function convexBackend(): Backend {
  return {
    async me() {
      return await call("query", "users:me", {});
    },
    async listPublicTools() {
      return await call("query", "tools:listPublic", {});
    },
    async listTools(actor, category) {
      return await call("query", "tools:list", category ? { category } : {});
    },
    async myListings(actor) {
      return await call("query", "tools:mine", {});
    },
    async createTool(actor, input) {
      await call("mutation", "tools:create", input);
    },
    async updateTool(actor, toolId, input) {
      await call("mutation", "tools:update", { toolId, ...input });
    },
    async removeTool(actor, toolId) {
      await call("mutation", "tools:remove", { toolId });
    },
    async myRequests(actor) {
      return await call("query", "requests:mine", {});
    },
    async incomingRequests(actor) {
      return await call("query", "requests:incoming", {});
    },
    async createRequest(actor, toolId, startDate, endDate) {
      await call("mutation", "requests:create", { toolId, startDate, endDate });
    },
    async respond(actor, requestId, next) {
      await call("mutation", "requests:respond", { requestId, next });
    },
    async allLoans(actor) {
      return await call("query", "requests:allLoans", {});
    },
    async listUsers(actor) {
      return await call("query", "admin:listUsers", {});
    },
    async setTrustedLender(actor, userId, trusted) {
      await call("mutation", "admin:setTrustedLender", { userId, trusted });
    },
  };
}
