import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { clerkEnabled } from "@/lib/session";

// Clerk's middleware only exists in Clerk mode; the preview build passes through.
export default async function middleware(request: NextRequest) {
  if (!clerkEnabled) return NextResponse.next();
  const { clerkMiddleware } = await import("@clerk/nextjs/server");
  return clerkMiddleware()(request, {} as never);
}

export const config = {
  matcher: ["/((?!_next|.*\\..*).*)"],
};
