import { ArrowLeft, ScanSearch } from "lucide-react";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { errorMessage, get } from "../../lib/api";
import { LANG_LABEL, dateTime } from "../../lib/format";
import { useAsync } from "../../lib/hooks";
import type { Submission, Verdict } from "../../lib/types";
import CodeEditor from "../../components/CodeEditor";
import { Badge, Empty, ErrorBox, Loading, Notice, PageHeader } from "../../components/ui";

interface Side { submissionId: string; language: string; verdict: Verdict; createdAt: string; user: { name: string; rollNumber: string | null; batch: string | null } }
interface Pair { label: string; title: string; score: number; a: Side; b: Side }

export default function Similarity() {
  const { id } = useParams();
  const [threshold, setThreshold] = useState(60);
  const report = useAsync(() => get<{ compared: number; programs: number; pairs: Pair[] }>(`/contests/${id}/similarity?threshold=${threshold}`), [id, threshold]);
  const [open, setOpen] = useState<{ pair: Pair; codes: [string, string] } | null>(null);
  const [error, setError] = useState("");

  const show = async (pair: Pair) => {
    setError("");
    try {
      const [a, b] = await Promise.all([pair.a, pair.b].map((s) => get<Submission>(`/submissions/${s.submissionId}`)));
      setOpen({ pair, codes: [a.code, b.code] });
    } catch (e) { setError(errorMessage(e)); }
  };
  const who = (s: Side) => <><div className="font-semibold">{s.user.name}</div><div className="text-xs text-muted">{s.user.rollNumber ?? "—"} · {LANG_LABEL[s.language]} · {dateTime(s.createdAt)}</div></>;

  return (
    <>
      <Link to="/admin/contests" className="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-ink"><ArrowLeft className="h-4 w-4" /> Contests</Link>
      <PageHeader eyebrow="Faculty" title="Code similarity" subtitle="Compares each student's final program with everyone else's. Renamed variables, comments and spacing are ignored."
        actions={<label className="flex items-center gap-2 text-sm text-muted">Show from <select className="input w-auto" value={threshold} onChange={(e) => setThreshold(Number(e.target.value))}>{[40, 50, 60, 70, 80, 90].map((n) => <option key={n} value={n}>{n}%</option>)}</select></label>} />
      <div className="mb-4"><Notice>A high score is a reason to look, not proof. Short or standard solutions can match by chance, so read both programs and talk to the students.</Notice></div>
      {error && <div className="mb-4"><Notice tone="bad">{error}</Notice></div>}
      <div className="card overflow-hidden">
        {report.loading ? <Loading label="Comparing programs…" /> : report.error ? <div className="p-4"><ErrorBox message={report.error} onRetry={report.reload} /></div>
          : !report.data!.pairs.length ? <Empty icon={ScanSearch} title={`No pair reaches ${threshold}%`} hint={`${report.data!.compared} pairs of ${report.data!.programs} programs compared. Very short programs are left out.`} /> : (
          <table className="w-full">
            <thead><tr className="border-b border-line">{["Match", "Problem", "Student 1", "Student 2", ""].map((h, i) => <th key={i} className="table-head">{h}</th>)}</tr></thead>
            <tbody>{report.data!.pairs.map((p) => (
              <tr key={p.a.submissionId + p.b.submissionId} className="border-b border-line/60 last:border-0">
                <td className="table-cell"><Badge tone={p.score >= 85 ? "bad" : "warn"}>{p.score}%</Badge></td>
                <td className="table-cell">{p.label}: {p.title}</td><td className="table-cell">{who(p.a)}</td><td className="table-cell">{who(p.b)}</td>
                <td className="table-cell text-right"><button className="btn-secondary" onClick={() => show(p)}>Compare</button></td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
      {open && (
        <div className="fixed inset-0 z-50 flex flex-col bg-bg p-4">
          <div className="mb-3 flex items-center justify-between"><b>{open.pair.label}: {open.pair.title} · {open.pair.score}% similar</b><button className="btn-secondary" onClick={() => setOpen(null)}>Close</button></div>
          <div className="grid min-h-0 flex-1 gap-3 md:grid-cols-2">{([open.pair.a, open.pair.b] as const).map((s, i) => (
            <div key={i} className="card flex min-h-0 flex-col overflow-hidden"><div className="border-b border-line px-4 py-2 text-sm">{who(s)}</div><div className="min-h-0 flex-1"><CodeEditor readOnly language={s.language} value={open.codes[i]} /></div></div>
          ))}</div>
        </div>
      )}
    </>
  );
}
