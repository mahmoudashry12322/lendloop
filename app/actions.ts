"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getBackend } from "@/lib/backend";
import { actorOf, getSessionUser } from "@/lib/session";
import type { Actor, RequestStatus, ToolInput } from "@/lib/types";

/**
 * Every mutation runs on the server with the signed-in identity. The browser
 * only ever sends form fields; it never sends a user id or a role, so there is
 * nothing for a client to forge.
 */
async function withActor(path: string, fn: (actor: Actor) => Promise<void>) {
  const user = await getSessionUser();
  if (!user) redirect("/sign-in");

  let message: string | null = null;
  try {
    await fn(actorOf(user));
  } catch (error) {
    message = error instanceof Error ? error.message : "Something went wrong.";
  }

  revalidatePath(path);
  redirect(message ? `${path}?error=${encodeURIComponent(message)}` : path);
}

function toolInput(form: FormData): ToolInput {
  return {
    name: String(form.get("name") ?? ""),
    category: String(form.get("category") ?? ""),
    condition: String(form.get("condition") ?? ""),
    description: String(form.get("description") ?? ""),
  };
}

export async function createTool(form: FormData) {
  await withActor("/app/listings", async (actor) => {
    const backend = await getBackend();
    await backend.createTool(actor, toolInput(form));
  });
}

export async function updateTool(form: FormData) {
  await withActor("/app/listings", async (actor) => {
    const backend = await getBackend();
    await backend.updateTool(actor, String(form.get("toolId")), toolInput(form));
  });
}

export async function removeTool(form: FormData) {
  await withActor(String(form.get("from") ?? "/app/listings"), async (actor) => {
    const backend = await getBackend();
    await backend.removeTool(actor, String(form.get("toolId")));
  });
}

export async function requestTool(form: FormData) {
  await withActor("/app", async (actor) => {
    const backend = await getBackend();
    await backend.createRequest(
      actor,
      String(form.get("toolId")),
      String(form.get("startDate")),
      String(form.get("endDate")),
    );
  });
}

export async function respondToRequest(form: FormData) {
  const next = String(form.get("next")) as RequestStatus;
  const from = String(form.get("from") ?? "/app/incoming");
  await withActor(from, async (actor) => {
    const backend = await getBackend();
    await backend.respond(actor, String(form.get("requestId")), next);
  });
}

export async function setTrustedLender(form: FormData) {
  await withActor("/app/admin", async (actor) => {
    const backend = await getBackend();
    await backend.setTrustedLender(
      actor,
      String(form.get("userId")),
      String(form.get("trusted")) === "true",
    );
  });
}
