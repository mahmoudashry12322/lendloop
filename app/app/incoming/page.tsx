import { getBackend } from "@/lib/backend";
import { actorOf, getSessionUser } from "@/lib/session";
import { formatDate, formatWhen } from "@/lib/format";
import { respondToRequest } from "../../actions";
import { Empty, ErrorBanner, StatusPill } from "../../components/ui";

export default async function IncomingPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  const user = await getSessionUser();
  const backend = await getBackend();
  const rows = await backend.incomingRequests(actorOf(user!));

  return (
    <>
      <div className="section-head" style={{ marginTop: 32 }}>
        <h2>Incoming requests</h2>
        <span className="meta">{rows.filter((r) => r.status === "pending").length} waiting</span>
      </div>
      <ErrorBanner message={error} />

      <div className="rows">
        {rows.map((row) => (
          <article className="row" key={row.id}>
            <div className="row-head">
              <div>
                <h3>{row.toolName}</h3>
                <p className="sub">
                  {row.borrowerName} wants it {formatDate(row.startDate)} → {formatDate(row.endDate)}
                </p>
              </div>
              <StatusPill status={row.status} overdue={row.overdue} />
            </div>

            <div className="actions">
              {row.status === "pending" ? (
                <>
                  <form action={respondToRequest}>
                    <input type="hidden" name="requestId" value={row.id} />
                    <input type="hidden" name="next" value="approved" />
                    <input type="hidden" name="from" value="/app/incoming" />
                    <button className="button small" type="submit">
                      Approve
                    </button>
                  </form>
                  <form action={respondToRequest}>
                    <input type="hidden" name="requestId" value={row.id} />
                    <input type="hidden" name="next" value="declined" />
                    <input type="hidden" name="from" value="/app/incoming" />
                    <button className="button small ghost" type="submit">
                      Decline
                    </button>
                  </form>
                </>
              ) : null}
              {row.status === "approved" ? (
                <form action={respondToRequest}>
                  <input type="hidden" name="requestId" value={row.id} />
                  <input type="hidden" name="next" value="returned" />
                  <input type="hidden" name="from" value="/app/incoming" />
                  <button className="button small" type="submit">
                    Mark returned
                  </button>
                </form>
              ) : null}
            </div>

            {row.activity.length > 0 ? (
              <ul className="activity">
                {row.activity.map((item, i) => (
                  <li key={i}>
                    <span className="kind">{item.kind.replace(/_/g, " ")}</span>
                    <span>{item.detail}</span>
                    <span className="mono">{formatWhen(item.at)}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </article>
        ))}
      </div>
      {rows.length === 0 ? <Empty>No one has asked to borrow from you yet.</Empty> : null}
    </>
  );
}
