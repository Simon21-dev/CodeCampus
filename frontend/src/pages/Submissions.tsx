import { ListChecks, X } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { get } from "../lib/api";
import { dateTime, LANG_LABEL, timeAgo } from "../lib/format";
import { useAsync } from "../lib/hooks";
import type { Paged, Submission, SubmissionRow } from "../lib/types";
import CodeEditor from "../components/CodeEditor";
import { SubmissionResultView } from "../components/ResultPanel";
import { Badge, Empty, ErrorBox, Loading, PageHeader, Pager, VerdictBadge } from "../components/ui";

export function SubmissionModal({ id, onClose }: { id: string; onClose: () => void }) {
  const sub = useAsync(() => get<Submission & { user?: { name: string } }>(`/submissions/${id}`), [id]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div className="card flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-line px-5 py-3">
          <div>
            <b>{sub.data?.problem.title ?? "Submission"}</b>
            {sub.data && <div className="text-xs text-muted">{sub.data.user?.name ? `${sub.data.user.name} · ` : ""}{LANG_LABEL[sub.data.language]} · {dateTime(sub.data.createdAt)}{sub.data.contestId && " · contest"}</div>}
          </div>
          <button onClick={onClose} className="text-muted hover:text-ink"><X className="h-5 w-5" /></button>
        </div>
        {sub.loading ? <Loading /> : sub.error || !sub.data ? <div className="p-4"><ErrorBox message={sub.error ?? "Not found"} /></div> : (
          <div className="grid min-h-0 flex-1 overflow-y-auto lg:grid-cols-2">
            <div className="h-[420px] border-b border-line lg:h-auto lg:border-b-0 lg:border-r"><CodeEditor language={sub.data.language} value={sub.data.code} readOnly /></div>
            <div className="p-5"><SubmissionResultView sub={sub.data} /></div>
          </div>
        )}
      </div>
    </div>
  );
}

export default function Submissions() {
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const list = useAsync(() => get<Paged<SubmissionRow>>(`/submissions?page=${page}&limit=25`), [page]);
  return (
    <>
      <PageHeader eyebrow="History" title="My Submissions" subtitle="Every graded submission is stored with its per-test results, so your history feeds your analytics." />
      <div className="card overflow-hidden">
        {list.loading ? <Loading /> : list.error ? <div className="p-4"><ErrorBox message={list.error} onRetry={list.reload} /></div> : !list.data?.rows.length ? (
          <Empty icon={ListChecks} title="No submissions yet" hint="Solve a problem and submit to see it here." action={<Link to="/problems" className="btn-primary">Browse problems</Link>} />
        ) : (
          <>
            <table className="w-full">
              <thead><tr className="border-b border-line"><th className="table-head">Problem</th><th className="table-head">Verdict</th><th className="table-head hidden md:table-cell">Language</th><th className="table-head hidden md:table-cell">Tests</th><th className="table-head hidden lg:table-cell">Runtime</th><th className="table-head text-right">Submitted</th></tr></thead>
              <tbody>{list.data.rows.map((r) => (
                <tr key={r.id} className="cursor-pointer border-b border-line/60 last:border-0 hover:bg-panel2" onClick={() => setOpen(r.id)}>
                  <td className="table-cell font-semibold">{r.problem.title}{r.contestId && <Badge tone="brand" className="ml-2">Contest</Badge>}</td>
                  <td className="table-cell"><VerdictBadge verdict={r.verdict} /></td>
                  <td className="table-cell hidden text-muted md:table-cell">{LANG_LABEL[r.language]}</td>
                  <td className="table-cell hidden text-muted md:table-cell">{r.passedCount}/{r.totalCount}</td>
                  <td className="table-cell hidden text-muted lg:table-cell">{r.runtimeMs ?? "—"} ms</td>
                  <td className="table-cell text-right text-muted">{timeAgo(r.createdAt)}</td>
                </tr>
              ))}</tbody>
            </table>
            <Pager page={page} total={list.data.total} limit={25} onPage={setPage} />
          </>
        )}
      </div>
      {open && <SubmissionModal id={open} onClose={() => setOpen(null)} />}
    </>
  );
}
