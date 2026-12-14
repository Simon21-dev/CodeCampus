import { Swords } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { get } from "../lib/api";
import { useAsync } from "../lib/hooks";
import type { Problem } from "../lib/types";
import ProblemSolver from "../components/ProblemSolver";
import { ErrorBox, Loading, Notice } from "../components/ui";

export default function ProblemPage() {
  const { slug } = useParams();
  const { data, error, loading, reload } = useAsync(() => get<Problem>(`/problems/${slug}`), [slug]);
  if (loading) return <Loading />;
  if (error || !data) return <ErrorBox message={error ?? "Problem not found"} onRetry={reload} />;
  return (
    <ProblemSolver key={data.id} problem={data}
      header={data.activeContest ? (
        <Notice tone="warn"><Swords className="mr-1 inline h-4 w-4" /> This problem is part of the running contest <Link className="font-semibold underline" to={`/contests/${data.activeContest.id}`}>{data.activeContest.title}</Link>. Submissions here are practice only — submit from the contest page for them to count.</Notice>
      ) : undefined} />
  );
}
