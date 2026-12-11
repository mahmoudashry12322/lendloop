import Link from "next/link";
import { getBackend } from "@/lib/backend";
import { actorOf, getSessionUser } from "@/lib/session";
import { CATEGORIES } from "@/convex/lib/domain";
import { plusDays } from "@/lib/format";
import { requestTool } from "../actions";
import { Empty, ErrorBanner } from "../components/ui";

export default async function BoardPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; error?: string }>;
}) {
  const { category, error } = await searchParams;
  const user = await getSessionUser();
  const backend = await getBackend();
  const tools = await backend.listTools(actorOf(user!), category);

  return (
    <>
      <div className="section-head" style={{ marginTop: 32 }}>
        <h2>All tools</h2>
        <span className="meta">{tools.filter((t) => t.available).length} available</span>
      </div>
      <ErrorBanner message={error} />

      <div className="filters">
        <Link className={`chip ${!category ? "active" : ""}`} href="/app">
          All
        </Link>
        {CATEGORIES.map((c) => (
          <Link key={c} className={`chip ${category === c ? "active" : ""}`} href={`/app?category=${encodeURIComponent(c)}`}>
            {c}
          </Link>
        ))}
      </div>

      <div className="grid">
        {tools.map((tool) => (
          <article className="card" key={tool.id}>
            <div className="card-row">
              <h3>{tool.name}</h3>
              <span className={tool.available ? "pill ok" : "pill off"}>
                <span className="dot" />
                {tool.available ? "available" : "on loan"}
              </span>
            </div>
            <p className="sub" style={{ marginTop: 6 }}>
              {tool.category} · {tool.condition} · lent by {tool.ownerName}
            </p>
            <p style={{ fontSize: 14, margin: "10px 0 0" }}>{tool.description}</p>

            {tool.isMine ? (
              <p className="meta" style={{ marginTop: 12 }}>This is your listing.</p>
            ) : tool.available ? (
              <form className="inline" action={requestTool}>
                <input type="hidden" name="toolId" value={tool.id} />
                <label className="field">
                  From
                  <input type="date" name="startDate" defaultValue={plusDays(1)} required />
                </label>
                <label className="field">
                  To
                <input type="date" name="endDate" defaultValue={plusDays(3)} required />
                </label>
                <button className="button small" type="submit">
                  Request
                </button>
              </form>
            ) : (
              <p className="meta" style={{ marginTop: 12 }}>Back on the shelf when the loan ends.</p>
            )}
          </article>
        ))}
      </div>
      {tools.length === 0 ? <Empty>No tools in this category yet.</Empty> : null}
    </>
  );
}
