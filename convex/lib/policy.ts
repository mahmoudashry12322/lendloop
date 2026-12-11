import { ConvexError } from "convex/values";
import { PolicyError } from "./domain";

/**
 * The domain rules throw PolicyError (domain.ts stays dependency-free so the
 * preview store and the checks share it). Convex redacts the message of a plain
 * Error in production ("Server Error"), so a broken rule is re-thrown as a
 * ConvexError: the user sees "You can only change your own listings." instead.
 */
export function enforce<T>(rule: () => T): T {
  try {
    return rule();
  } catch (error) {
    if (error instanceof PolicyError) throw new ConvexError(error.message);
    throw error;
  }
}
