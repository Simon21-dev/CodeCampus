import { FileSpreadsheet, Laptop, LogIn, Smartphone } from "lucide-react";
import { useState } from "react";
import { download, errorMessage, get } from "../../lib/api";
import { dateTime } from "../../lib/format";
import { useAsync } from "../../lib/hooks";
import type { Paged } from "../../lib/types";
import { Badge, Empty, ErrorBox, Loading, Notice, PageHeader, Pager, Spinner } from "../../components/ui";

interface Login {
  id: string; client: string; deviceType: string; deviceName: string; ip: string | null; loginAt: string; lastSeenAt: string; logoutAt: string | null; logoutReason: string | null;
  user: { name: string; email: string; rollNumber: string | null; batch: string | null };
}
const REASON: Record<string, string> = {
  LOGOUT: "Logged out", SIGNED_OUT_REMOTELY: "Signed out from another device", PASSWORD_CHANGED: "Password changed", ACCOUNT_CHANGED: "Account changed by faculty",
  TOKEN_REUSE: "Closed for security", EXPIRED: "Closed without logging out",
};

export default function AdminLogins() {
  const [f, setF] = useState({ q: "", batch: "", from: "", to: "", online: "", role: "" });
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const query = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const logins = useAsync(() => get<Paged<Login>>(`/users/logins?${query}&page=${page}`), [query, page]);
  const batches = useAsync(() => get<Array<{ batch: string }>>("/users/batches"), []);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => { setF({ ...f, [k]: e.target.value }); setPage(1); };
  const exportAll = async () => {
    setBusy(true); setError("");
    try { await download(`/users/logins/export?${query}`, "login-history.xlsx"); } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };

  return (
    <>
      <PageHeader eyebrow="Faculty" title="Login history" subtitle="When each account signed in and out, and on which device."
        actions={<button className="btn-primary" disabled={busy} onClick={exportAll}>{busy ? <Spinner /> : <FileSpreadsheet className="h-4 w-4" />} Export to Excel</button>} />
      {error && <div className="mb-4"><Notice tone="bad">{error}</Notice></div>}
      <div className="card mb-4 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-6">
        <input className="input lg:col-span-2" placeholder="Name, e-mail or roll number" value={f.q} onChange={set("q")} />
        <select className="input" aria-label="Batch" value={f.batch} onChange={set("batch")}><option value="">All batches</option>{batches.data?.map((b) => <option key={b.batch}>{b.batch}</option>)}</select>
        <input className="input" type="date" aria-label="From" value={f.from} onChange={set("from")} />
        <input className="input" type="date" aria-label="To" value={f.to} onChange={set("to")} />
        <select className="input" aria-label="Show" value={f.role ? "ADMIN" : f.online} onChange={(e) => { const v = e.target.value; setF({ ...f, online: v === "true" ? v : "", role: v === "ADMIN" ? v : "" }); setPage(1); }}>
          <option value="">All student logins</option><option value="true">Signed in now</option><option value="ADMIN">Faculty logins</option>
        </select>
      </div>
      <div className="card overflow-x-auto">
        {logins.loading && !logins.data ? <Loading /> : logins.error ? <div className="p-4"><ErrorBox message={logins.error} onRetry={logins.reload} /></div> : !logins.data!.rows.length ? <Empty icon={LogIn} title="No logins match" /> : (
          <table className="w-full">
            <thead><tr className="border-b border-line">{["Student", "Login", "Logout", "Device", "IP address"].map((h) => <th key={h} className="table-head">{h}</th>)}</tr></thead>
            <tbody>{logins.data!.rows.map((l) => (
              <tr key={l.id} className="border-b border-line/60 last:border-0">
                <td className="table-cell"><div className="font-semibold">{l.user.name}</div><div className="text-xs text-muted">{l.user.rollNumber ?? l.user.email}{l.user.batch ? ` · ${l.user.batch}` : ""}</div></td>
                <td className="table-cell whitespace-nowrap text-sm">{dateTime(l.loginAt)}</td>
                <td className="table-cell text-sm">{l.logoutAt ? <>{dateTime(l.logoutAt)}<div className="text-xs text-muted">{REASON[l.logoutReason ?? ""] ?? ""}</div></> : <><Badge tone="ok">Signed in</Badge><div className="mt-1 text-xs text-muted">Last active {dateTime(l.lastSeenAt)}</div></>}</td>
                <td className="table-cell text-sm"><span className="flex items-center gap-2">{l.deviceType === "LAPTOP" ? <Laptop className="h-4 w-4 text-muted" /> : <Smartphone className="h-4 w-4 text-muted" />} {l.deviceName}</span></td>
                <td className="table-cell font-mono text-xs text-muted">{l.ip ?? "—"}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
        {logins.data && <Pager page={page} total={logins.data.total} limit={logins.data.limit} onPage={setPage} />}
      </div>
    </>
  );
}
