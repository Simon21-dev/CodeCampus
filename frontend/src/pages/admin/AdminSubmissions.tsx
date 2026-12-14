import { ListChecks } from "lucide-react";
import { useState } from "react";
import { get } from "../../lib/api";
import { LANG_LABEL, timeAgo, VERDICT_LABEL } from "../../lib/format";
import { useAsync } from "../../lib/hooks";
import type { Paged, SubmissionRow, Verdict } from "../../lib/types";
import { Badge, Empty, ErrorBox, Loading, PageHeader, Pager, VerdictBadge } from "../../components/ui";
import { SubmissionModal } from "../Submissions";

const VERDICTS: Verdict[] = ["ACCEPTED", "WRONG_ANSWER", "COMPILATION_ERROR", "RUNTIME_ERROR", "TIME_LIMIT_EXCEEDED", "MEMORY_LIMIT_EXCEEDED", "PENDING"];

export default function AdminSubmissions() {
  const [page, setPage] = useState(1);
  const [verdict, setVerdict] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const list = useAsync(() => get<Paged<SubmissionRow>>(`/submissions/all?page=${page}&limit=30${verdict ? `&verdict=${verdict}` : ""}`), [page, verdict]);
  return (
    <>
      <PageHeader eyebrow="Faculty" title="All submissions" subtitle="Review any student's code and per-test results." />
      <select className="input mb-4 w-auto" value={verdict} onChange={(e) => { setVerdict(e.target.value); setPage(1); }}>
        <option value="">All verdicts</option>{VERDICTS.map((v) => <option key={v} value={v}>{VERDICT_LABEL[v]}</option>)}
      </select>
      <div className="card overflow-hidden">
        {list.loading ? <Loading /> : list.error ? <div className="p-4"><ErrorBox message={list.error} /></div> : !list.data?.rows.length ? <Empty icon={ListChecks} title="No submissions" /> : (
          <>
            <table className="w-full">
              <thead><tr className="border-b border-line"><th className="table-head">Student</th><th className="table-head">Problem</th><th className="table-head">Verdict</th><th className="table-head hidden md:table-cell">Language</th><th className="table-head hidden md:table-cell">Tests</th><th className="table-head text-right">When</th></tr></thead>
              <tbody>{list.data.rows.map((r) => (
                <tr key={r.id} className="cursor-pointer border-b border-line/60 last:border-0 hover:bg-panel2" onClick={() => setOpen(r.id)}>
                  <td className="table-cell"><div className="font-semibold">{r.user?.name}</div><div className="text-xs text-muted">{r.user?.rollNumber ?? r.user?.email}</div></td>
                  <td className="table-cell">{r.problem.title}{r.contestId && <Badge tone="brand" className="ml-2">Contest</Badge>}</td>
                  <td className="table-cell"><VerdictBadge verdict={r.verdict} /></td>
                  <td className="table-cell hidden text-muted md:table-cell">{LANG_LABEL[r.language]}</td>
                  <td className="table-cell hidden text-muted md:table-cell">{r.passedCount}/{r.totalCount}</td>
                  <td className="table-cell text-right text-muted">{timeAgo(r.createdAt)}</td>
                </tr>
              ))}</tbody>
            </table>
            <Pager page={page} total={list.data.total} limit={30} onPage={setPage} />
          </>
        )}
      </div>
      {open && <SubmissionModal id={open} onClose={() => setOpen(null)} />}
    </>
  );
}
