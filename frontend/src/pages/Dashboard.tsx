import { ArrowRight, Braces, CheckCircle2, Flame, Percent, Swords, Trophy } from "lucide-react";
import { Link } from "react-router-dom";
import { get } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import { useAsync } from "../lib/hooks";
import { dateTime, LANG_LABEL, timeAgo } from "../lib/format";
import type { ContestListItem, Paged, Verdict } from "../lib/types";
import { ActivityChart, LanguageBars, TopicBars, VerdictPie } from "../components/Charts";
import { Badge, Empty, ErrorBox, Loading, PageHeader, StatCard, VerdictBadge } from "../components/ui";

interface MyAnalytics {
  totals: { submissions: number; solved: number; totalProblems: number; accepted: number; acceptanceRate: number; rank: number | null; streak: number };
  verdicts: Array<{ verdict: Verdict; count: number }>;
  languages: Array<{ language: string; count: number }>;
  topics: Array<{ topic: string; attempted: number; solved: number }>;
  activity: Array<{ date: string; submissions: number; accepted: number }>;
  recent: Array<{ id: string; verdict: Verdict; language: string; createdAt: string; problem: { title: string; slug: string } }>;
}

export default function Dashboard() {
  const { user } = useAuth();
  const stats = useAsync(() => get<MyAnalytics>("/analytics/me"), []);
  const contests = useAsync(() => get<Paged<ContestListItem>>("/contests?limit=20"), []);
  const live = (contests.data?.rows ?? []).filter((c) => c.status !== "ENDED").sort((a, b) => +new Date(a.startTime) - +new Date(b.startTime)).slice(0, 3);

  if (stats.loading) return <Loading />;
  if (stats.error || !stats.data) return <ErrorBox message={stats.error ?? "Failed to load"} onRetry={stats.reload} />;
  const d = stats.data;
  const weak = d.topics.filter((t) => t.attempted > t.solved).sort((a, b) => (b.attempted - b.solved) - (a.attempted - a.solved)).slice(0, 3);

  return (
    <>
      <PageHeader eyebrow="Your progress" title={`Welcome back, ${user?.name.split(" ")[0]}`} subtitle="Track your coding performance, topic strengths and contest activity."
        actions={<Link to="/problems" className="btn-primary">Solve a problem <ArrowRight className="h-4 w-4" /></Link>} />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Problems solved" value={<>{d.totals.solved}<span className="text-lg text-muted">/{d.totals.totalProblems}</span></>} icon={CheckCircle2} tone="ok" hint={`${d.totals.submissions} submissions total`} />
        <StatCard label="Acceptance rate" value={`${d.totals.acceptanceRate}%`} icon={Percent} tone="info" hint={`${d.totals.accepted} accepted submissions`} />
        <StatCard label="Leaderboard rank" value={d.totals.rank ? `#${d.totals.rank}` : "—"} icon={Trophy} hint={d.totals.rank ? "Practice leaderboard" : "Solve a problem to get ranked"} />
        <StatCard label="Current streak" value={`${d.totals.streak} day${d.totals.streak === 1 ? "" : "s"}`} icon={Flame} tone="warn" hint="Days in a row with a submission" />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <div className="card p-5 xl:col-span-2">
          <h3 className="font-display font-semibold">Activity · last 30 days</h3>
          <ActivityChart data={d.activity} />
        </div>
        <div className="card p-5">
          <h3 className="font-display font-semibold">Verdicts</h3>
          {d.verdicts.length ? <VerdictPie data={d.verdicts} /> : <Empty icon={Braces} title="No submissions yet" />}
        </div>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <div className="card p-5 xl:col-span-2">
          <div className="flex items-center justify-between"><h3 className="font-display font-semibold">Topic-wise performance</h3>
            {weak.length > 0 && <span className="text-xs text-muted">Needs practice: {weak.map((w) => <Badge key={w.topic} tone="warn" className="ml-1">{w.topic}</Badge>)}</span>}
          </div>
          {d.topics.length ? <TopicBars data={d.topics} a="attempted" b="solved" aLabel="Attempted" bLabel="Solved" /> : <Empty icon={Braces} title="Attempt problems to see topic insights" />}
        </div>
        <div className="card p-5">
          <h3 className="font-display font-semibold">Languages used</h3>
          {d.languages.length ? <LanguageBars data={d.languages} /> : <Empty icon={Braces} title="No data yet" />}
        </div>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <div className="card">
          <div className="flex items-center justify-between border-b border-line px-5 py-4"><h3 className="font-display font-semibold">Recent submissions</h3><Link to="/submissions" className="text-xs font-semibold text-brand">View all</Link></div>
          {d.recent.length ? d.recent.map((r) => (
            <Link key={r.id} to={`/problems/${r.problem.slug}`} className="flex items-center justify-between gap-3 border-b border-line/60 px-5 py-3 last:border-0 hover:bg-panel2">
              <div className="min-w-0"><div className="truncate text-sm font-semibold">{r.problem.title}</div><div className="text-xs text-muted">{LANG_LABEL[r.language]} · {timeAgo(r.createdAt)}</div></div>
              <VerdictBadge verdict={r.verdict} />
            </Link>
          )) : <Empty icon={Braces} title="Nothing here yet" hint="Your latest submissions will show up here." />}
        </div>
        <div className="card">
          <div className="flex items-center justify-between border-b border-line px-5 py-4"><h3 className="font-display font-semibold">Upcoming &amp; live contests</h3><Link to="/contests" className="text-xs font-semibold text-brand">All contests</Link></div>
          {live.length ? live.map((c) => (
            <Link key={c.id} to={`/contests/${c.id}`} className="flex items-center justify-between gap-3 border-b border-line/60 px-5 py-3 last:border-0 hover:bg-panel2">
              <div className="min-w-0"><div className="truncate text-sm font-semibold">{c.title}</div><div className="text-xs text-muted">{dateTime(c.startTime)} · {c.problemCount} problems</div></div>
              <Badge tone={c.status === "RUNNING" ? "ok" : "info"}>{c.status === "RUNNING" ? "Live" : "Upcoming"}</Badge>
            </Link>
          )) : <Empty icon={Swords} title="No contests scheduled" />}
        </div>
      </div>
    </>
  );
}
