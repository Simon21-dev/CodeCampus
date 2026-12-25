import { ArrowLeft, CheckCircle2, Clock, ListOrdered, Lock, ShieldCheck, Trophy, XCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { del, errorMessage, get, post } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import { useExam } from "../context/ExamContext";
import { secureApp } from "../lib/secure";
import { dateTime, duration } from "../lib/format";
import { useAsync, useNow } from "../lib/hooks";
import type { ContestDetail } from "../lib/types";
import Markdown from "../components/Markdown";
import Standings from "../components/Standings";
import { Badge, Empty, ErrorBox, Loading, Notice, Spinner, Tabs } from "../components/ui";
import { statusBadge } from "./Contests";

export function useContestClock(c: ContestDetail | null) {
  const now = useNow(1000);
  // Correct for client clock drift using the server time from the response.
  const [skew, setSkew] = useState(0);
  useEffect(() => { if (c) setSkew(new Date(c.serverTime).getTime() - Date.now()); }, [c]);
  const t = now + skew;
  if (!c) return { status: "UPCOMING" as const, label: "", ms: 0 };
  const start = new Date(c.startTime).getTime(), end = new Date(c.endTime).getTime();
  if (t < start) return { status: "UPCOMING" as const, label: "Starts in", ms: start - t };
  if (t <= end) return { status: "RUNNING" as const, label: "Ends in", ms: end - t };
  return { status: "ENDED" as const, label: "Ended", ms: 0 };
}

export default function ContestPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const { exam, enter } = useExam();
  const navigate = useNavigate();
  const contest = useAsync(() => get<ContestDetail>(`/contests/${id}`), [id]);
  const clock = useContestClock(contest.data);
  const [tab, setTab] = useState<"problems" | "standings" | "rules">("problems");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Reload after finishing or entering the exam, so this page shows the new state.
  const sittingId = exam?.id;
  useEffect(() => { contest.reload(true); }, [sittingId]); // eslint-disable-line

  // Reload when the contest starts so problems appear without a manual refresh.
  useEffect(() => { if (contest.data && clock.status !== contest.data.status) contest.reload(true); }, [clock.status]); // eslint-disable-line

  if (contest.loading) return <Loading />;
  if (contest.error || !contest.data) return <ErrorBox message={contest.error ?? "Not found"} onRetry={contest.reload} />;
  const c = contest.data;
  const student = user?.role !== "ADMIN";
  const sitting = exam?.contestId === c.id;
  const guarded = c.secureMode && student && clock.status !== "ENDED"; // problems open only from inside the exam
  const canEnter = guarded && c.registered && (clock.status === "RUNNING" || clock.ms <= 15 * 60_000);

  async function start() {
    setBusy(true); setError("");
    try { await enter(c.id); } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  }

  async function toggleRegister() {
    if (!user) return navigate("/login");
    setBusy(true); setError("");
    try { c.registered ? await del(`/contests/${c.id}/register`) : await post(`/contests/${c.id}/register`); await contest.reload(true); }
    catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  }

  return (
    <>
      <Link to="/contests" className="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-ink"><ArrowLeft className="h-4 w-4" /> All contests</Link>
      <div className="card relative mb-5 overflow-hidden p-6">
        <div className="pointer-events-none absolute -right-20 -top-20 h-64 w-64 rounded-full bg-brand/10 blur-3xl" />
        <div className="flex flex-wrap items-start justify-between gap-6">
          <div className="max-w-2xl">
            <div className="flex items-center gap-2">{statusBadge(clock.status)}{c.registered && <Badge tone="brand">Registered</Badge>}{c.secureMode && <Badge tone="info"><ShieldCheck className="h-3 w-3" /> Secure exam</Badge>}{c.batches.map((b) => <Badge key={b}>{b}</Badge>)}</div>
            <h1 className="mt-3 font-display text-3xl font-bold">{c.title}</h1>
            <p className="mt-2 text-sm text-muted">{c.description}</p>
            <div className="mt-3 text-xs text-muted">{dateTime(c.startTime)} → {dateTime(c.endTime)} · {c.participantCount} participants · {c.penaltyMinutes} min penalty per wrong attempt</div>
          </div>
          <div className="text-right">
            {clock.status !== "ENDED" && (
              <div className="mb-3">
                <div className="text-xs font-semibold uppercase tracking-wider text-muted">{clock.label}</div>
                <div className="font-mono text-3xl font-bold text-brand">{duration(clock.ms)}</div>
              </div>
            )}
            {student && !sitting && clock.status !== "ENDED" && (
              (clock.status === "UPCOMING" || !c.registered) && (
                <button className={c.registered ? "btn-secondary" : "btn-primary"} disabled={busy} onClick={toggleRegister}>
                  {busy && <Spinner />} {c.registered ? "Unregister" : "Register now"}
                </button>
              )
            )}
          </div>
        </div>
        {guarded && !sitting && c.examFinished && <div className="mt-5"><Notice tone="ok">You have finished this exam. Your answers are saved.</Notice></div>}
        {guarded && !sitting && !c.examFinished && (
          <div className="mt-5 rounded-xl border border-line bg-panel2 p-4 text-sm">
            <b>How this exam works</b>
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted">
              <li>Open it in the <b className="text-ink">CodeCampus Secure</b> app on your laptop. The app locks the laptop.</li>
              {c.requirePhone && <li>Scan the QR code with your phone and sign in there too. The phone stays on the exam screen until the end.</li>}
              <li>Leaving either screen pauses the exam and is recorded. After {c.maxViolations} violations only the invigilator can unlock it.</li>
            </ol>
            {secureApp ? (canEnter ? <button className="btn-primary mt-4" disabled={busy} onClick={start}>{busy ? <Spinner /> : <ShieldCheck className="h-4 w-4" />} Start secure exam</button>
              : <p className="mt-3 font-semibold">{c.registered ? "You can enter 15 minutes before the start." : "Register first, then start the exam here."}</p>)
              : <p className="mt-3 font-semibold text-warn">You are in a normal browser. Sign in with the CodeCampus Secure app to take this exam.</p>}
          </div>
        )}
        {error && <div className="mt-4"><Notice tone="bad">{error}</Notice></div>}
      </div>

      <div className="card overflow-hidden">
        <Tabs value={tab} onChange={setTab} tabs={[
          { id: "problems", label: <span className="flex items-center gap-1.5"><ListOrdered className="h-3.5 w-3.5" /> Problems</span> },
          { id: "standings", label: <span className="flex items-center gap-1.5"><Trophy className="h-3.5 w-3.5" /> Standings</span> },
          { id: "rules", label: "Rules" },
        ]} />
        {tab === "problems" && (
          clock.status === "UPCOMING" && !c.problems.length ? (
            <Empty icon={Lock} title={`${c.problemCount} problems unlock when the contest starts`} hint="Register now so you're ready to go." />
          ) : (
            <>
              {clock.status === "RUNNING" && !c.registered && user?.role !== "ADMIN" && <div className="p-4"><Notice tone="warn">Register to submit solutions for this contest.</Notice></div>}
              <table className="w-full">
                <thead><tr className="border-b border-line"><th className="table-head w-14">#</th><th className="table-head">Problem</th><th className="table-head">Topic</th><th className="table-head text-right">Points</th><th className="table-head w-20 text-center">Status</th></tr></thead>
                <tbody>{c.problems.map((p) => (
                  <tr key={p.id} className="border-b border-line/60 last:border-0 hover:bg-panel2">
                    <td className="table-cell font-display font-bold text-brand">{p.label}</td>
                    <td className="table-cell">{guarded && !sitting ? <span className="font-semibold">{p.title}</span> : <Link className="font-semibold hover:text-brand" to={`/contests/${c.id}/problems/${p.slug}`}>{p.title}</Link>}</td>
                    <td className="table-cell"><Badge tone="brand">{p.topic}</Badge></td>
                    <td className="table-cell text-right font-semibold">{p.points}</td>
                    <td className="table-cell text-center">{p.my?.solved ? <CheckCircle2 className="mx-auto h-5 w-5 text-ok" /> : p.my?.wrongAttempts ? <span className="inline-flex items-center gap-1 text-xs text-bad"><XCircle className="h-4 w-4" />{p.my.wrongAttempts}</span> : <Clock className="mx-auto h-4 w-4 text-line" />}</td>
                  </tr>
                ))}</tbody>
              </table>
            </>
          )
        )}
        {tab === "standings" && <Standings contestId={c.id} startTime={c.startTime} />}
        {tab === "rules" && <div className="p-5"><Markdown>{c.rules || "_No additional rules._"}</Markdown></div>}
      </div>
    </>
  );
}
