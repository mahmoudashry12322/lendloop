import { getBackend } from "@/lib/backend";
import { actorOf, getSessionUser } from "@/lib/session";
import { CATEGORIES, CONDITIONS } from "@/convex/lib/domain";
import { createTool, removeTool, updateTool } from "../../actions";
import { Empty, ErrorBanner } from "../../components/ui";

export default async function ListingsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  const user = await getSessionUser();
  const backend = await getBackend();
  const mine = await backend.myListings(actorOf(user!));

  return (
    <>
      <div className="section-head" style={{ marginTop: 32 }}>
        <h2>My listings</h2>
        <span className="meta">{mine.filter((t) => !t.removed).length} active</span>
      </div>
      <ErrorBanner message={error} />

      <form className="card" action={createTool}>
        <h3>List a tool</h3>
        <p className="sub">Neighbours see the name, category, condition and your note.</p>
        <div className="inline" style={{ marginTop: 14 }}>
          <label className="field">
            Name
            <input name="name" placeholder="Bosch hammer drill" required minLength={2} maxLength={80} />
          </label>
          <label className="field">
            Category
            <select name="category" defaultValue="power tools">
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Condition
            <select name="condition" defaultValue="good">
              {CONDITIONS.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="inline">
          <label className="field" style={{ flex: 1 }}>
            Description
            <textarea name="description" maxLength={400} placeholder="Corded, SDS bits included." />
          </label>
          <button className="button" type="submit">
            Add listing
          </button>
        </div>
      </form>

      <div className="rows" style={{ marginTop: 16 }}>
        {mine.map((tool) => (
          <article className="row" key={tool.id}>
            <div className="row-head">
              <div>
                <h3>{tool.name}</h3>
                <p className="sub">
                  {tool.category} · {tool.condition} · {tool.available ? "available" : "on loan"}
                </p>
              </div>
              <span className={tool.removed ? "pill off" : tool.available ? "pill ok" : "pill warn"}>
                {tool.removed ? "removed" : tool.available ? "listed" : "on loan"}
              </span>
            </div>

            {!tool.removed ? (
              <>
                <details>
                  <summary>Edit details</summary>
                  <form action={updateTool} className="inline">
                    <input type="hidden" name="toolId" value={tool.id} />
                    <label className="field">
                      Name
                      <input name="name" defaultValue={tool.name} required />
                    </label>
                    <label className="field">
                      Category
                      <select name="category" defaultValue={tool.category}>
                        {CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="field">
                      Condition
                      <select name="condition" defaultValue={tool.condition}>
                        {CONDITIONS.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="field" style={{ flex: 1 }}>
                      Description
                      <input name="description" defaultValue={tool.description} maxLength={400} />
                    </label>
                    <button className="button small" type="submit">
                      Save
                    </button>
                  </form>
                </details>
                <form action={removeTool} style={{ marginTop: 12 }}>
                  <input type="hidden" name="toolId" value={tool.id} />
                  <input type="hidden" name="from" value="/app/listings" />
                  <button className="button small danger" type="submit">
                    Remove listing
                  </button>
                </form>
              </>
            ) : null}
          </article>
        ))}
      </div>
      {mine.length === 0 ? <Empty>You have not listed anything yet.</Empty> : null}
    </>
  );
}
