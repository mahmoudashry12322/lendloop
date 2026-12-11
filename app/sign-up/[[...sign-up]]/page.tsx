import { redirect } from "next/navigation";
import { clerkEnabled, getSessionUser } from "@/lib/session";
import { ClerkSignUp } from "../../components/clerk-sign-in";
import { TopBar } from "../../components/ui";

export default async function SignUpPage() {
  // Preview mode has no accounts to create: pick a seeded identity instead.
  if (!clerkEnabled) redirect("/sign-in");

  const user = await getSessionUser();
  if (user) redirect("/app");

  return (
    <>
      <TopBar />
      <main className="wrap">
        <ClerkSignUp />
      </main>
    </>
  );
}
