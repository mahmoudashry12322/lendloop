import Link from "next/link";
import { redirect } from "next/navigation";
import { clerkEnabled, getSessionUser } from "@/lib/session";
import { ClerkUserBadge } from "../components/user-badge";
import { TopBar } from "../components/ui";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  if (!user) redirect("/sign-in");

  return (
    <>
      <TopBar user={user}>
        <Link href="/app">Board</Link>
        <Link href="/app/listings">My listings</Link>
        <Link href="/app/requests">My requests</Link>
        <Link href="/app/incoming">Incoming</Link>
        {user.role === "admin" ? <Link href="/app/admin">Admin</Link> : null}
        {clerkEnabled ? <ClerkUserBadge /> : <Link href="/sign-out">Sign out</Link>}
      </TopBar>
      <main className="wrap">{children}</main>
    </>
  );
}
