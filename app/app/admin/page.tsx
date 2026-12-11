import { redirect } from "next/navigation";
import { getBackend } from "@/lib/backend";
import { actorOf, getSessionUser } from "@/lib/session";
import { formatDate } from "@/lib/format";
import { removeTool, setTrustedLender } from "../../actions";
import { ErrorBanner, StatusPill } from "../../components/ui";

export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  const user = await getSessionUser();
  if (!user) redirect("/sign-in");
  if (user.role !== "admin") redirect("/app");
  const backend = await getBackend();
  const actor = actorOf(user);

  const [loans, users, allTools] = await Promise.all([
    backend.allLoans(actor),
    backend.listUsers(actor),
    backend.listTools(actor),
  ]);

  return (
    <>
      <div className="section-head" style={{ marginTop: 32 }}>
        <h2>Admin</h2>
        <span className="pill admin">admin only</span>
      </div>
      <ErrorBanner message={error} />

      <section className="section" style={{ marginTop: 8 }}>
        <h3>Active loans</h3>
        <div className="card" style={{ padding: 0, overflow: "hidden" }}>
          <table>
            <thead>
              <tr>
                <th>Tool</th>
                <th>Borrower</th>
                <th>Due</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {loans.map((loan) => (
                <tr key={loan.id}>
                  <td>{loan.toolName}</td>
                  <td>{loan.borrowerName}</td>
                  <td className="mono">{formatDate(loan.endDate)}</td>
                  <td>
                    <StatusPill status={loan.status} overdue={loan.overdue} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {loans.length === 0 ? <p className="empty" style={{ border: "none" }}>No active loans.</p> : null}
        </div>
      </section>

      <section className="section">
        <h3>Members</h3>
        <div className="card" style={{ padding: 0, overflow: "hidden" }}>
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Role</th>
                <th>Trusted lender</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {users.map((member) => (
                <tr key={member.id}>
                  <td>{member.name}</td>
                  <td className="meta">{member.email}</td>
                  <td>{member.role}</td>
                  <td>{member.trustedLender ? <span className="pill ok">trusted</span> : <span className="pill off">no</span>}</td>
                  <td>
                    <form action={setTrustedLender}>
                      <input type="hidden" name="userId" value={member.id} />
                      <input type="hidden" name="trusted" value={String(!member.trustedLender)} />
                      <button className="button small ghost" type="submit">
                        {member.trustedLender ? "Remove trust" : "Mark trusted"}
                      </button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="section">
        <h3>All listings</h3>
        <div className="card" style={{ padding: 0, overflow: "hidden" }}>
          <table>
            <thead>
              <tr>
                <th>Tool</th>
                <th>Owner</th>
                <th>Category</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {allTools.map((tool) => (
                <tr key={tool.id}>
                  <td>{tool.name}</td>
                  <td>{tool.ownerName}</td>
                  <td className="meta">{tool.category}</td>
                  <td>
                    <form action={removeTool}>
                      <input type="hidden" name="toolId" value={tool.id} />
                      <input type="hidden" name="from" value="/app/admin" />
                      <button className="button small danger" type="submit">
                        Remove
                      </button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {allTools.length === 0 ? <p className="empty" style={{ border: "none" }}>No listings.</p> : null}
        </div>
      </section>
    </>
  );
}
