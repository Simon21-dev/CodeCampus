import { Eye, EyeOff, FileCode2, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { del, errorMessage, get, patch } from "../../lib/api";
import { useAsync } from "../../lib/hooks";
import { dateTime } from "../../lib/format";
import type { Paged, ProblemListItem } from "../../lib/types";
import { Badge, Empty, ErrorBox, Loading, Notice, PageHeader, Pager } from "../../components/ui";

export default function AdminProblems() {
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [msg, setMsg] = useState("");
  const list = useAsync(() => get<Paged<ProblemListItem>>(`/problems?includeDrafts=true&page=${page}&limit=25${q ? `&q=${encodeURIComponent(q)}` : ""}`), [page, q]);

  const togglePublish = async (p: ProblemListItem) => {
    try { await patch(`/problems/${p.id}/publish`, { isPublished: !p.isPublished }); list.reload(true); } catch (e) { setMsg(errorMessage(e)); }
  };
  const remove = async (p: ProblemListItem) => {
    if (!confirm(`Delete "${p.title}"? Its submissions and discussion will be deleted too.`)) return;
    try { await del(`/problems/${p.id}`); list.reload(true); } catch (e) { setMsg(errorMessage(e)); }
  };

  return (
    <>
      <PageHeader eyebrow="Faculty" title="Problem bank" subtitle="Draft problems stay hidden from students. Add them to a contest, or publish them for practice."
        actions={<Link to="/admin/problems/new" className="btn-primary"><Plus className="h-4 w-4" /> New problem</Link>} />
      {msg && <div className="mb-3"><Notice tone="bad">{msg}</Notice></div>}
      <input className="input mb-4 max-w-sm" placeholder="Search problems…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
      <div className="card overflow-hidden">
        {list.loading ? <Loading /> : list.error ? <div className="p-4"><ErrorBox message={list.error} /></div> : !list.data?.rows.length ? <Empty icon={FileCode2} title="No problems yet" action={<Link to="/admin/problems/new" className="btn-primary">Create the first one</Link>} /> : (
          <>
            <table className="w-full">
              <thead><tr className="border-b border-line"><th className="table-head">Title</th><th className="table-head">Topic</th><th className="table-head">Status</th><th className="table-head hidden md:table-cell">Submissions</th><th className="table-head hidden lg:table-cell">Created</th><th className="table-head text-right">Actions</th></tr></thead>
              <tbody>{list.data.rows.map((p) => (
                <tr key={p.id} className="border-b border-line/60 last:border-0">
                  <td className="table-cell font-semibold">{p.title}<div className="font-mono text-[11px] font-normal text-muted">{p.slug}</div></td>
                  <td className="table-cell"><Badge tone="brand">{p.topic}</Badge></td>
                  <td className="table-cell">{p.isPublished ? <Badge tone="ok">Published</Badge> : <Badge>Draft</Badge>}</td>
                  <td className="table-cell hidden text-muted md:table-cell">{p.submissions} {p.acceptanceRate !== null && `· ${p.acceptanceRate}%`}</td>
                  <td className="table-cell hidden text-muted lg:table-cell">{dateTime(p.createdAt)}</td>
                  <td className="table-cell">
                    <div className="flex justify-end gap-1">
                      <button className="btn-ghost px-2" title={p.isPublished ? "Unpublish" : "Publish"} onClick={() => togglePublish(p)}>{p.isPublished ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button>
                      <Link className="btn-ghost px-2" title="Edit" to={`/admin/problems/${p.id}/edit`}><Pencil className="h-4 w-4" /></Link>
                      <button className="btn-ghost px-2 hover:text-bad" title="Delete" onClick={() => remove(p)}><Trash2 className="h-4 w-4" /></button>
                    </div>
                  </td>
                </tr>
              ))}</tbody>
            </table>
            <Pager page={page} total={list.data.total} limit={25} onPage={setPage} />
          </>
        )}
      </div>
    </>
  );
}
