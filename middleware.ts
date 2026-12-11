import { NextResponse } from "next/server";
import type { NextFetchEvent, NextMiddleware, NextRequest } from "next/server";
import { clerkEnabled } from "@/lib/mode";

// Clerk's middleware only exists in live mode; the preview build passes through.
let clerkHandler: NextMiddleware | null = null;

export default async function middleware(request: NextRequest, event: NextFetchEvent) {
  if (!clerkEnabled) return NextResponse.next();
  if (!clerkHandler) {
    const { clerkMiddleware } = await import("@clerk/nextjs/server");
    clerkHandler = clerkMiddleware();
  }
  // Pass the real fetch event through: Clerk needs it, an empty object breaks it.
  return clerkHandler(request, event);
}

export const config = {
  matcher: ["/((?!_next|.*\\..*).*)"],
};
