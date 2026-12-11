import { getBackend } from "@/lib/backend";
import { actorOf, getSessionUser } from "@/lib/session";
import { formatDate, formatWhen } from "@/lib/format";
import { respondToRequest } from "../../actions";
import { Empty, ErrorBanner, StatusPill } from "../../components/ui";

export default async function RequestsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  const user = await getSessionUser();
  const backend = await getBackend();
  const rows = await backend.myRequests(actorOf(user!));

  return (
    <>
      <div className="section-head" style={{ marginTop: 32 }}>
        <h2>My requests</h2>
        <span className="meta">{rows.length} total</span>
      </div>
      <ErrorBanner message={error} />

      <div className="rows">
        {rows.map((row) => (
          <article className="row" key={row.id}>
            <div className="row-head">
              <div>
                <h3>{row.toolName}</h3>
                <p className="sub">
                  {row.category} · lent by {row.ownerName} · {formatDate(row.startDate)} → {formatDate(row.endDate)}
                </p>
              </div>
              <StatusPill status={row.status} overdue={row.overdue} />
            </div>

            {row.status === "approved" ? (
              <form className="actions" action={respondToRequest}>
                <input type="hidden" name="requestId" value={row.id} />
                <input type="hidden" name="next" value="cancelled" />
                <input type="hidden" name="from" value="/app/requests" />
                <button className="button small ghost" type="submit">
                  Cancel this loan
                </button>
              </form>
            ) : null}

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
      {rows.length === 0 ? <Empty>You have not borrowed anything yet. Pick something from the board.</Empty> : null}
    </>
  );
}
