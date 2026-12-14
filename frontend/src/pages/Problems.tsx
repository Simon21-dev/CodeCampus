import { CheckCircle2, Circle, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { get } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import { useAsync } from "../lib/hooks";
import type { Paged, ProblemListItem } from "../lib/types";
import { Badge, Empty, ErrorBox, Loading, PageHeader, Pager } from "../components/ui";

export default function Problems() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");
  const topic = params.get("topic") ?? "";
  const status = params.get("status") ?? "";
  const page = Number(params.get("page") ?? 1);
  const meta = useAsync(() => get<{ tags: string[]; topics: string[] }>("/problems/meta/tags"), []);

  const setParam = (k: string, v: string) => { const n = new URLSearchParams(params); v ? n.set(k, v) : n.delete(k); if (k !== "page") n.delete("page"); setParams(n); };
  useEffect(() => { const t = setTimeout(() => q !== (params.get("q") ?? "") && setParam("q", q), 300); return () => clearTimeout(t); }); // debounce search

  const qs = new URLSearchParams({ page: String(page), limit: "20", ...(params.get("q") ? { q: params.get("q")! } : {}), ...(topic ? { topic } : {}), ...(status ? { status } : {}) });
  const list = useAsync(() => get<Paged<ProblemListItem>>(`/problems?${qs}`), [qs.toString()]);

  return (
    <>
      <PageHeader eyebrow="Practice" title="Problems" subtitle="Every problem is judged against visible sample cases and hidden test cases in an isolated sandbox." />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative min-w-[240px] flex-1">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted" />
          <input className="input pl-9" placeholder="Search by title, tag or topic…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select className="input w-auto" value={topic} onChange={(e) => setParam("topic", e.target.value)}>
          <option value="">All topics</option>
          {meta.data?.topics.map((t) => <option key={t}>{t}</option>)}
        </select>
        {user && (
          <select className="input w-auto" value={status} onChange={(e) => setParam("status", e.target.value)}>
            <option value="">Any status</option><option value="solved">Solved</option><option value="unsolved">Unsolved</option>
          </select>
        )}
      </div>

      <div className="card overflow-hidden">
        {list.loading ? <Loading /> : list.error ? <div className="p-4"><ErrorBox message={list.error} onRetry={list.reload} /></div> : !list.data?.rows.length ? (
          <Empty icon={Search} title="No problems found" hint="Try another search or topic." />
        ) : (
          <>
            <table className="w-full">
              <thead><tr className="border-b border-line"><th className="table-head w-12"></th><th className="table-head">Title</th><th className="table-head hidden md:table-cell">Topic</th><th className="table-head hidden lg:table-cell">Tags</th><th className="table-head text-right">Acceptance</th></tr></thead>
              <tbody>
                {list.data.rows.map((p) => (
                  <tr key={p.id} className="border-b border-line/60 last:border-0 hover:bg-panel2">
                    <td className="table-cell">{p.solved ? <CheckCircle2 className="h-4 w-4 text-ok" /> : <Circle className="h-4 w-4 text-line" />}</td>
                    <td className="table-cell"><Link to={`/problems/${p.slug}`} className="font-semibold hover:text-brand">{p.title}</Link></td>
                    <td className="table-cell hidden md:table-cell"><Badge tone="brand">{p.topic}</Badge></td>
                    <td className="table-cell hidden lg:table-cell"><div className="flex flex-wrap gap-1">{p.tags.slice(0, 4).map((t) => <span key={t} className="chip">{t}</span>)}</div></td>
                    <td className="table-cell text-right text-muted">{p.acceptanceRate === null ? "—" : `${p.acceptanceRate}%`}<div className="text-[10px]">{p.submissions} submissions</div></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Pager page={page} total={list.data.total} limit={20} onPage={(p) => setParam("page", String(p))} />
          </>
        )}
      </div>
    </>
  );
}
