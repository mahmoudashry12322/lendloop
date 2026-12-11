import Link from "next/link";
import { clerkEnabled, getSessionUser } from "@/lib/session";
import { previewUsers } from "@/lib/preview/store";
import { redirect } from "next/navigation";
import { ClerkSignIn } from "../../components/clerk-sign-in";
import { TopBar } from "../../components/ui";

export default async function SignInPage() {
  const user = await getSessionUser();
  if (user) redirect("/app");

  if (clerkEnabled) {
    return (
      <>
        <TopBar />
        <main className="wrap">
          <ClerkSignIn />
        </main>
      </>
    );
  }

  // Preview mode: pick a seeded identity instead of creating a Clerk account.
  return (
    <>
      <TopBar />
      <main className="wrap">
        <section className="hero">
          <p className="eyebrow">Preview mode</p>
          <h1>Sign in to lend or borrow</h1>
          <p className="lede">
            No Clerk keys are configured, so this build runs against a seeded in-memory store. Pick an
            identity to try the flows.
          </p>
          <div className="rows" style={{ maxWidth: 520 }}>
            {previewUsers().map((u) => (
              <article className="row" key={u.id}>
                <div className="row-head">
                  <div>
                    <h3>{u.name}</h3>
                    <p className="sub">
                      {u.email} · {u.role}
                      {u.trustedLender ? " · trusted lender" : ""}
                    </p>
                  </div>
                  <Link className="button small" href={`/preview-signin?as=${u.id}`}>
                    Continue
                  </Link>
                </div>
              </article>
            ))}
          </div>
          <p className="sub" style={{ marginTop: 20 }}>
            With Clerk keys set, this page renders Clerk&apos;s <code>&lt;SignIn /&gt;</code> instead.
          </p>
        </section>
      </main>
    </>
  );
}
