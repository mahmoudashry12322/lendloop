import Link from "next/link";
import { getBackend } from "@/lib/backend";
import { getSessionUser } from "@/lib/session";
import { TopBar } from "./components/ui";

export default async function HomePage() {
  const backend = await getBackend();
  const [tools, user] = await Promise.all([backend.listPublicTools(), getSessionUser()]);

  return (
    <>
      <TopBar user={user}>
        {user ? <Link href="/app">Board</Link> : <Link href="/sign-in">Sign in</Link>}
      </TopBar>
      <main className="wrap">
        <section className="hero">
          <p className="eyebrow">Neighbourhood tool library</p>
          <h1>
            Borrow what you need.
            <br />
            Lend what you don&apos;t.
          </h1>
          <p className="lede">
            A shared shelf for your street. List the drill you use twice a year, borrow the ladder you
            need once, and let the reminders handle the rest.
          </p>
          <Link className="button" href={user ? "/app" : "/sign-in"}>
            {user ? "Open the board" : "Sign in to lend or borrow"}
          </Link>
        </section>

        <section className="section">
          <div className="section-head">
            <h2>Available now</h2>
            <span className="meta">{tools.length} tools</span>
          </div>
          <p className="sub">
            Name and category only. Owner details and descriptions stay private until a request is approved.
          </p>
          <div className="grid" style={{ marginTop: 16 }}>
            {tools.map((tool) => (
              <article className="card tight" key={tool.id}>
                <h3>{tool.name}</h3>
                <span className="pill">{tool.category}</span>
              </article>
            ))}
            {tools.length === 0 ? <p className="empty">Nothing on the shelf right now.</p> : null}
          </div>
        </section>
      </main>
    </>
  );
}
