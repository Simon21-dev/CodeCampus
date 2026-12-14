import clsx from "clsx";
import { Trophy } from "lucide-react";
import { useEffect } from "react";
import { get } from "../lib/api";
import { useAsync } from "../lib/hooks";
import { getSocket } from "../lib/socket";
import { useAuth } from "../context/AuthContext";
import { Avatar, Empty, ErrorBox, Loading } from "./ui";

interface Board {
  rows: Array<{ rank: number; userId: string; name: string; batch: string | null; points: number; penalty: number; solved: number;
    problems: Record<string, { solved: boolean; wrongAttempts: number; solvedAt: string | null; penalty: number }> }>;
  problems: Array<{ problemId: string; label: string; points: number }>;
  total: number;
}

/** ICPC-style standings grid, refreshed live when the server pushes "contest:standings". */
export default function Standings({ contestId, startTime }: { contestId: string; startTime: string }) {
  const { user } = useAuth();
  const board = useAsync(() => get<Board>(`/contests/${contestId}/leaderboard?limit=200`), [contestId]);

  useEffect(() => {
    const socket = getSocket();
    const room = `contest:${contestId}`;
    const join = () => socket.emit("room:join", room);
    join();
    socket.on("connect", join);
    let t: ReturnType<typeof setTimeout>;
    const onUpdate = (p: { contestId: string }) => { if (p.contestId === contestId) { clearTimeout(t); t = setTimeout(() => board.reload(true), 400); } };
    socket.on("contest:standings", onUpdate);
    return () => { socket.emit("room:leave", room); socket.off("connect", join); socket.off("contest:standings", onUpdate); clearTimeout(t); };
  }, [contestId, board.reload]);

  if (board.loading) return <Loading />;
  if (board.error || !board.data) return <ErrorBox message={board.error ?? "Failed"} onRetry={board.reload} />;
  const { rows, problems } = board.data;
  if (!rows.length) return <Empty icon={Trophy} title="No participants yet" hint="Registered students appear here." />;
  const start = new Date(startTime).getTime();

  return (
    <div className="overflow-x-auto">
      <table className="w-full">
        <thead><tr className="border-b border-line">
          <th className="table-head w-14">#</th><th className="table-head">Participant</th>
          <th className="table-head text-right">Score</th><th className="table-head text-right">Penalty</th>
          {problems.map((p) => <th key={p.problemId} className="table-head text-center">{p.label}<div className="font-normal normal-case tracking-normal">{p.points}</div></th>)}
        </tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.userId} className={clsx("border-b border-line/60 last:border-0", r.userId === user?.id && "bg-brand/5")}>
              <td className="table-cell font-display font-bold text-muted">{r.rank <= 3 && r.points > 0 ? ["🥇", "🥈", "🥉"][r.rank - 1] : r.rank}</td>
              <td className="table-cell"><div className="flex items-center gap-2"><Avatar name={r.name} size={26} /><div><div className="text-sm font-semibold">{r.name}{r.userId === user?.id && <span className="ml-1 text-xs text-brand">(you)</span>}</div>{r.batch && <div className="text-[11px] text-muted">{r.batch}</div>}</div></div></td>
              <td className="table-cell text-right font-display font-bold">{r.points}</td>
              <td className="table-cell text-right text-muted">{r.penalty}</td>
              {problems.map((p) => {
                const c = r.problems[p.problemId];
                return (
                  <td key={p.problemId} className="table-cell text-center">
                    {c?.solved ? (
                      <div className="mx-auto w-16 rounded-md bg-ok/15 py-1 text-xs font-bold text-ok">
                        +{c.wrongAttempts || ""}<div className="text-[10px] font-normal">{Math.floor((new Date(c.solvedAt!).getTime() - start) / 60000)}m</div>
                      </div>
                    ) : c?.wrongAttempts ? (
                      <div className="mx-auto w-16 rounded-md bg-bad/15 py-1 text-xs font-bold text-bad">−{c.wrongAttempts}</div>
                    ) : <span className="text-line">·</span>}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
