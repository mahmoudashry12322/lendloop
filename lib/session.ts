import { cookies } from "next/headers";
import type { Actor, SessionUser } from "./types";
import { userById } from "./preview/store";

/**
 * Clerk is used whenever its keys are configured. Without them the app runs in
 * preview mode against the in-memory store, so the UI can be reviewed (and
 * screenshotted) without provisioning an account.
 */
export const clerkEnabled = Boolean(
  process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && process.env.CLERK_SECRET_KEY,
);

export const PREVIEW_COOKIE = "lendloop_preview_user";

export async function getSessionUser(): Promise<SessionUser | null> {
  if (!clerkEnabled) {
    const id = (await cookies()).get(PREVIEW_COOKIE)?.value;
    return id ? userById(id) : null;
  }
  const { getBackend } = await import("./backend");
  return (await getBackend()).me();
}

export function actorOf(user: SessionUser): Actor {
  return { userId: user.id, role: user.role };
}
