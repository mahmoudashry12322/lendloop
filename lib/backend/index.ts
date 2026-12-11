import { clerkEnabled } from "../session";
import type { Backend } from "./types";

export async function getBackend(): Promise<Backend> {
  if (clerkEnabled && process.env.NEXT_PUBLIC_CONVEX_URL) {
    const { convexBackend } = await import("./convex");
    return convexBackend();
  }
  const { previewBackend } = await import("./preview");
  return previewBackend();
}
