import { Activity, FileSpreadsheet, ScanSearch, ShieldCheck, BookOpenCheck, Pencil, Plus, Trash2, Trophy, Users } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { del, download, errorMessage, get, post } from "../../lib/api";
import { dateTime } from "../../lib/format";
import { useAsync } from "../../lib/hooks";
import type { ContestListItem, Paged } from "../../lib/types";
import { Empty, ErrorBox, Loading, Notice, PageHeader } from "../../components/ui";
import { statusBadge } from "../Contests";

interface Participant { joinedAt: string; user: { id: string; name: string; email: string; rollNumber: string | null; batch: string | null } }

export default function AdminContests() {
  const list = useAsync(() => get<Paged<ContestListItem>>("/contests?limit=100"), []);
  const [msg, setMsg] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const [roster, setRoster] = useState<{ title: string; rows: Participant[] } | null>(null);

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    setMsg(null);
    try { await fn(); setMsg({ tone: "ok", text: ok }); list.reload(true); } catch (e) { setMsg({ tone: "bad", text: errorMessage(e) }); }
  };

  return (
    <>
      <PageHeader eyebrow="Faculty" title="Contests & assessments" subtitle="Schedule timed contests from the problem bank. Problems stay hidden until the start time."
        actions={<Link to="/admin/contests/new" className="btn-primary"><Plus className="h-4 w-4" /> New contest</Link>} />
      {msg && <div className="mb-4"><Notice tone={msg.tone}>{msg.text}</Notice></div>}
      <div className="card overflow-hidden">
        {list.loading ? <Loading /> : list.error ? <div className="p-4"><ErrorBox message={list.error} /></div> : !list.data?.rows.length ? (
          <Empty icon={Trophy} title="No contests yet" action={<Link to="/admin/contests/new" className="btn-primary">Create a contest</Link>} />
        ) : (
          <table className="w-full">
            <thead><tr className="border-b border-line"><th className="table-head">Contest</th><th className="table-head">Status</th><th className="table-head hidden md:table-cell">Window</th><th className="table-head">Participants</th><th className="table-head text-right">Actions</th></tr></thead>
            <tbody>{list.data.rows.map((c) => (
              <tr key={c.id} className="border-b border-line/60 last:border-0">
                <td className="table-cell"><Link to={`/contests/${c.id}`} className="font-semibold hover:text-brand">{c.title}</Link><div className="flex flex-wrap items-center gap-1.5 text-xs text-muted">{c.problemCount} problems{c.secureMode && <span className="flex items-center gap-1 text-info"><ShieldCheck className="h-3 w-3" /> Secure</span>}{c.batches.join(", ")}</div></td>
                <td className="table-cell">{statusBadge(c.status)}</td>
                <td className="table-cell hidden text-xs text-muted md:table-cell">{dateTime(c.startTime)}<br />{dateTime(c.endTime)}</td>
                <td className="table-cell text-muted">{c.participantCount}</td>
                <td className="table-cell"><div className="flex justify-end gap-1">
                  {c.secureMode && <Link className="btn-ghost px-2" title="Live exam monitor" to={`/admin/contests/${c.id}/monitor`}><Activity className="h-4 w-4" /></Link>}
                  {c.status !== "UPCOMING" && <Link className="btn-ghost px-2" title="Code similarity" to={`/admin/contests/${c.id}/similarity`}><ScanSearch className="h-4 w-4" /></Link>}
                  {c.status !== "UPCOMING" && <button className="btn-ghost px-2" title="Marks to Excel" onClick={() => act(() => download(`/contests/${c.id}/export`, "marks.xlsx"), "Marks exported")}><FileSpreadsheet className="h-4 w-4" /></button>}
                  <button className="btn-ghost px-2" title="Participants" onClick={async () => setRoster({ title: c.title, rows: await get<Participant[]>(`/contests/${c.id}/participants`) })}><Users className="h-4 w-4" /></button>
                  {c.status === "ENDED" && <button className="btn-ghost px-2" title="Publish problems for practice" onClick={() => act(() => post(`/contests/${c.id}/publish-problems`), "Problems published for practice")}><BookOpenCheck className="h-4 w-4" /></button>}
                  <Link className="btn-ghost px-2" title="Edit" to={`/admin/contests/${c.id}/edit`}><Pencil className="h-4 w-4" /></Link>
                  <button className="btn-ghost px-2 hover:text-bad" title="Delete" onClick={() => confirm(`Delete "${c.title}"?`) && act(() => del(`/contests/${c.id}`), "Contest deleted")}><Trash2 className="h-4 w-4" /></button>
                </div></td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>

      {roster && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={() => setRoster(null)}>
          <div className="card max-h-[80vh] w-full max-w-2xl overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="border-b border-line px-5 py-4"><b>{roster.title}</b> · {roster.rows.length} participants</div>
            {roster.rows.length ? (
              <table className="w-full"><thead><tr className="border-b border-line"><th className="table-head">Name</th><th className="table-head">Roll no.</th><th className="table-head">Batch</th><th className="table-head">Joined</th></tr></thead>
                <tbody>{roster.rows.map((p) => <tr key={p.user.id} className="border-b border-line/60"><td className="table-cell">{p.user.name}<div className="text-xs text-muted">{p.user.email}</div></td><td className="table-cell text-muted">{p.user.rollNumber ?? "—"}</td><td className="table-cell text-muted">{p.user.batch ?? "—"}</td><td className="table-cell text-xs text-muted">{dateTime(p.joinedAt)}</td></tr>)}</tbody></table>
            ) : <Empty icon={Users} title="Nobody has registered yet" />}
          </div>
        </div>
      )}
    </>
  );
}
