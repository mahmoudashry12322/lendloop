import { NextResponse, type NextRequest } from "next/server";
import { clerkEnabled, PREVIEW_COOKIE } from "@/lib/session";
import { userById } from "@/lib/preview/store";

/** Preview-only sign-in: sets a session cookie for a seeded identity. */
export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  if (clerkEnabled) return NextResponse.redirect(new URL("/sign-in", url));

  const as = url.searchParams.get("as") ?? "u_amina";
  if (!userById(as)) return NextResponse.redirect(new URL("/sign-in", url));

  const target = url.searchParams.get("next") ?? "/app";
  const response = NextResponse.redirect(new URL(target, url));
  response.cookies.set(PREVIEW_COOKIE, as, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 8,
  });
  return response;
}
