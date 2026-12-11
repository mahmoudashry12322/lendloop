"use client";

import dynamic from "next/dynamic";

const UserButton = dynamic(
  () => import("@clerk/nextjs").then((mod) => mod.UserButton),
  { ssr: false },
);

/** Only mounted in Clerk mode (the preview build has no Clerk provider). */
export function ClerkUserBadge() {
  // The sign-out destination is set on <ClerkProvider> (afterSignOutUrl).
  return <UserButton />;
}
