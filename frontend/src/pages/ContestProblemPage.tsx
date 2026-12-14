import { ArrowLeft, Timer } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { get } from "../lib/api";
import { duration } from "../lib/format";
import { useAsync } from "../lib/hooks";
import type { ContestDetail, Problem } from "../lib/types";
import ProblemSolver from "../components/ProblemSolver";
import { ErrorBox, Loading, Notice } from "../components/ui";
import { useContestClock } from "./ContestPage";

export default function ContestProblemPage() {
  const { id, slug } = useParams();
  const contest = useAsync(() => get<ContestDetail>(`/contests/${id}`), [id]);
  const problem = useAsync(() => get<Problem>(`/problems/${slug}`), [slug]);
  const clock = useContestClock(contest.data);

  if (contest.loading || problem.loading) return <Loading />;
  if (contest.error || problem.error || !contest.data || !problem.data) return <ErrorBox message={contest.error ?? problem.error ?? "Not found"} />;
  const c = contest.data;
  const p = c.problems.find((x) => x.slug === slug);

  return (
    <ProblemSolver key={problem.data.id} problem={problem.data} contestId={clock.status === "RUNNING" ? c.id : undefined}
      header={
        <div className="space-y-3">
          <div className="card flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
            <Link to={`/contests/${c.id}`} className="flex items-center gap-1.5 text-sm text-muted hover:text-ink"><ArrowLeft className="h-4 w-4" /> {c.title}</Link>
            <div className="flex items-center gap-4 text-sm">
              {p && <span className="font-semibold">Problem {p.label} · {p.points} pts</span>}
              {clock.status === "RUNNING" && <span className="flex items-center gap-1.5 font-mono font-bold text-brand"><Timer className="h-4 w-4" /> {duration(clock.ms)}</span>}
            </div>
          </div>
          {clock.status === "ENDED" && <Notice tone="warn">This contest has ended. Submissions now count as practice only.</Notice>}
          {clock.status === "RUNNING" && !c.registered && <Notice tone="warn">You are not registered for this contest — <Link to={`/contests/${c.id}`} className="font-semibold underline">register</Link> to submit.</Notice>}
        </div>
      } />
  );
}
