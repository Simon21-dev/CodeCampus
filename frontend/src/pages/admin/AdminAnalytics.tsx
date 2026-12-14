import { Activity, Braces, GraduationCap, ListChecks, Swords } from "lucide-react";
import { Link } from "react-router-dom";
import { get } from "../../lib/api";
import { useAsync } from "../../lib/hooks";
import type { Verdict } from "../../lib/types";
import { ActivityChart, LanguageBars, TopicBars, VerdictPie } from "../../components/Charts";
import { ErrorBox, Loading, PageHeader, StatCard } from "../../components/ui";

interface Overview {
  totals: { students: number; problems: number; submissions: number; contests: number; activeStudents7d: number };
  verdicts: Array<{ verdict: Verdict; count: number }>;
  activity: Array<{ date: string; submissions: number; accepted: number }>;
  problems: Array<{ id: string; title: string; slug: string; attempts: number; accepted: number; solvers: number; acceptanceRate: number }>;
  topics: Array<{ topic: string; attempts: number; accepted: number; acceptanceRate: number }>;
  languages: Array<{ language: string; count: number }>;
}

export default function AdminAnalytics() {
  const o = useAsync(() => get<Overview>("/analytics/overview"), []);
  if (o.loading) return <Loading />;
  if (o.error || !o.data) return <ErrorBox message={o.error ?? "Failed"} onRetry={o.reload} />;
  const d = o.data;
  const struggling = d.problems.filter((p) => p.attempts >= 3).sort((a, b) => a.acceptanceRate - b.acceptanceRate).slice(0, 5);
  return (
    <>
      <PageHeader eyebrow="Faculty" title="Class analytics" subtitle="Submission trends, topic-wise accuracy and the problems students struggle with most." />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard label="Students" value={d.totals.students} icon={GraduationCap} />
        <StatCard label="Active (7 days)" value={d.totals.activeStudents7d} icon={Activity} tone="ok" />
        <StatCard label="Problems" value={d.totals.problems} icon={Braces} tone="info" />
        <StatCard label="Submissions" value={d.totals.submissions} icon={ListChecks} tone="warn" />
        <StatCard label="Contests" value={d.totals.contests} icon={Swords} />
      </div>
      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <div className="card p-5 xl:col-span-2"><h3 className="font-display font-semibold">Submissions · last 30 days</h3><ActivityChart data={d.activity} /></div>
        <div className="card p-5"><h3 className="font-display font-semibold">Verdict distribution</h3><VerdictPie data={d.verdicts} /></div>
      </div>
      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <div className="card p-5 xl:col-span-2"><h3 className="font-display font-semibold">Topic-wise accuracy</h3><TopicBars data={d.topics} a="attempts" b="accepted" aLabel="Attempts" bLabel="Accepted" /></div>
        <div className="card p-5"><h3 className="font-display font-semibold">Languages</h3><LanguageBars data={d.languages} /></div>
      </div>
      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <div className="card overflow-hidden">
          <div className="border-b border-line px-5 py-4"><h3 className="font-display font-semibold">Most attempted problems</h3></div>
          <table className="w-full"><thead><tr className="border-b border-line"><th className="table-head">Problem</th><th className="table-head text-right">Attempts</th><th className="table-head text-right">Solvers</th><th className="table-head text-right">Acceptance</th></tr></thead>
            <tbody>{d.problems.map((p) => (
              <tr key={p.id} className="border-b border-line/60 last:border-0"><td className="table-cell"><Link to={`/problems/${p.slug}`} className="font-semibold hover:text-brand">{p.title}</Link></td><td className="table-cell text-right text-muted">{p.attempts}</td><td className="table-cell text-right text-muted">{p.solvers}</td><td className="table-cell text-right">{p.acceptanceRate}%</td></tr>
            ))}</tbody></table>
        </div>
        <div className="card p-5">
          <h3 className="font-display font-semibold">Where students struggle</h3>
          <p className="mb-3 text-xs text-muted">Lowest acceptance among problems with at least 3 attempts — candidates for a lab discussion.</p>
          {struggling.length ? struggling.map((p) => (
            <div key={p.id} className="mb-3">
              <div className="mb-1 flex justify-between text-sm"><span>{p.title}</span><span className="text-muted">{p.acceptanceRate}%</span></div>
              <div className="h-2 overflow-hidden rounded bg-panel2"><div className="h-full rounded bg-gradient-to-r from-bad to-warn" style={{ width: `${Math.max(3, p.acceptanceRate)}%` }} /></div>
            </div>
          )) : <p className="text-sm text-muted">Not enough data yet.</p>}
        </div>
      </div>
    </>
  );
}
