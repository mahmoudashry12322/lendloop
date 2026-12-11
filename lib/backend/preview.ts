import { previewStore } from "../preview/store";
import type { Backend } from "./types";
import type { SessionUser } from "../types";

export function previewBackend(): Backend {
  return {
    async me() {
      return null; // resolved from the preview cookie in lib/session.ts
    },
    async listPublicTools() {
      return previewStore.listPublic();
    },
    async listTools(actor, category) {
      return previewStore.list(actor, category);
    },
    async myListings(actor) {
      return previewStore.mine(actor);
    },
    async createTool(actor, input) {
      previewStore.createTool(actor, input);
    },
    async updateTool(actor, toolId, input) {
      previewStore.updateTool(actor, toolId, input);
    },
    async removeTool(actor, toolId) {
      previewStore.removeTool(actor, toolId);
    },
    async myRequests(actor) {
      return previewStore.myRequests(actor);
    },
    async incomingRequests(actor) {
      return previewStore.incoming(actor);
    },
    async createRequest(actor, toolId, startDate, endDate) {
      await previewStore.createRequest(actor, toolId, startDate, endDate);
    },
    async respond(actor, requestId, next) {
      await previewStore.respond(actor, requestId, next);
    },
    async allLoans(actor) {
      return previewStore.allLoans(actor);
    },
    async listUsers(actor): Promise<SessionUser[]> {
      return previewStore.listUsers(actor);
    },
    async setTrustedLender(actor, userId, trusted) {
      previewStore.setTrusted(actor, userId, trusted);
    },
  };
}
