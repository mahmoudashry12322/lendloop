import { clerkEnabled } from "../mode";
import type { Backend } from "./types";

export async function getBackend(): Promise<Backend> {
  if (clerkEnabled) {
    const { convexBackend } = await import("./convex");
    return convexBackend();
  }
  const { previewBackend } = await import("./preview");
  return previewBackend();
}
