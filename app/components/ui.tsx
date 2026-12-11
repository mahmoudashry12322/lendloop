import Link from "next/link";

export function TopBar({
  user,
  children,
}: {
  user?: { name: string; role: string } | null;
  children?: React.ReactNode;
}) {
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <Link href={user ? "/app" : "/"} className="brand">
          Lend<span>Loop</span>
        </Link>
        <nav className="nav">{children}</nav>
        {user ? (
          <span className="who">
            {user.name}
            {user.role === "admin" ? <span className="pill admin">admin</span> : null}
          </span>
        ) : null}
      </div>
    </header>
  );
}

export function StatusPill({ status, overdue }: { status: string; overdue?: boolean }) {
  if (overdue) return <span className="pill warn"><span className="dot" />overdue</span>;
  const map: Record<string, string> = {
    pending: "pill",
    approved: "pill ok",
    returned: "pill off",
    declined: "pill off",
    cancelled: "pill off",
  };
  return <span className={map[status] ?? "pill"}>{status}</span>;
}

export function ErrorBanner({ message }: { message?: string }) {
  if (!message) return null;
  return <p className="banner error">{message}</p>;
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="empty">{children}</p>;
}
