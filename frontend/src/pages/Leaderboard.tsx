import clsx from "clsx";
import { Medal, Trophy } from "lucide-react";
import { useState } from "react";
import { get } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import { timeAgo } from "../lib/format";
import { useAsync } from "../lib/hooks";
import { Avatar, Empty, ErrorBox, Loading, PageHeader, Pager } from "../components/ui";

interface Row { rank: number; userId: string; name: string; batch: string | null; solved: number; submissions: number; acceptanceRate: number; lastSolvedAt: string | null }
interface Board { rows: Row[]; total: number; page: number; limit: number; me: Row | null }

const PODIUM = ["from-[#f5d76e33] border-[#f5d76e55]", "from-[#c0c7d633] border-[#c0c7d655]", "from-[#d0915a33] border-[#d0915a55]"];

export default function Leaderboard() {
  const { user } = useAuth();
  const [page, setPage] = useState(1);
  const board = useAsync(() => get<Board>(`/leaderboard?page=${page}&limit=25`), [page]);

  return (
    <>
      <PageHeader eyebrow="Rankings" title="Leaderboard" subtitle="Students ranked by distinct problems solved. Ties go to whoever reached that count first. Powered by a Redis sorted set — updates the moment a verdict lands." />
      {board.loading ? <Loading /> : board.error || !board.data ? <ErrorBox message={board.error ?? "Failed"} onRetry={board.reload} /> : !board.data.rows.length ? (
        <div className="card"><Empty icon={Trophy} title="No rankings yet" hint="Solve a problem to appear on the leaderboard." /></div>
      ) : (
        <>
          {page === 1 && (
            <div className="mb-5 grid gap-4 md:grid-cols-3">
              {board.data.rows.slice(0, 3).map((r, i) => (
                <div key={r.userId} className={clsx("card flex items-center gap-4 border bg-gradient-to-br to-transparent p-5", PODIUM[i])}>
                  <div className="relative"><Avatar name={r.name} size={48} /><Medal className="absolute -bottom-1 -right-1 h-5 w-5 text-warn" /></div>
                  <div><div className="text-xs font-bold text-muted">#{r.rank}</div><div className="font-display text-lg font-bold">{r.name}</div><div className="text-xs text-muted">{r.solved} solved · {r.acceptanceRate}% acceptance</div></div>
                </div>
              ))}
            </div>
          )}
          {board.data.me && user && !board.data.rows.some((r) => r.userId === user.id) && (
            <div className="card mb-4 flex items-center justify-between border-brand/40 px-5 py-3 text-sm"><span>Your position</span><b>#{board.data.me.rank} · {board.data.me.solved} solved</b></div>
          )}
          <div className="card overflow-hidden">
            <table className="w-full">
              <thead><tr className="border-b border-line"><th className="table-head w-16">Rank</th><th className="table-head">Student</th><th className="table-head text-right">Solved</th><th className="table-head hidden text-right sm:table-cell">Submissions</th><th className="table-head hidden text-right sm:table-cell">Acceptance</th><th className="table-head hidden text-right md:table-cell">Last solve</th></tr></thead>
              <tbody>{board.data.rows.map((r) => (
                <tr key={r.userId} className={clsx("border-b border-line/60 last:border-0", r.userId === user?.id && "bg-brand/5")}>
                  <td className="table-cell font-display font-bold text-muted">#{r.rank}</td>
                  <td className="table-cell"><div className="flex items-center gap-2.5"><Avatar name={r.name} size={28} /><div><div className="font-semibold">{r.name}{r.userId === user?.id && <span className="ml-1 text-xs text-brand">(you)</span>}</div>{r.batch && <div className="text-[11px] text-muted">{r.batch}</div>}</div></div></td>
                  <td className="table-cell text-right font-display text-lg font-bold text-ok">{r.solved}</td>
                  <td className="table-cell hidden text-right text-muted sm:table-cell">{r.submissions}</td>
                  <td className="table-cell hidden text-right text-muted sm:table-cell">{r.acceptanceRate}%</td>
                  <td className="table-cell hidden text-right text-muted md:table-cell">{r.lastSolvedAt ? timeAgo(r.lastSolvedAt) : "—"}</td>
                </tr>
              ))}</tbody>
            </table>
            <Pager page={page} total={board.data.total} limit={25} onPage={setPage} />
          </div>
        </>
      )}
    </>
  );
}
