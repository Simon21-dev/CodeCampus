import { ArrowLeft, Laptop, Lock, RotateCcw, Smartphone, SquareX, Unlock, Users } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { errorMessage, get, post } from "../../lib/api";
import { dateTime, timeAgo } from "../../lib/format";
import { useAsync } from "../../lib/hooks";
import type { ExamState, ExamView } from "../../lib/types";
import { Badge, Empty, ErrorBox, Loading, Notice, PageHeader } from "../../components/ui";

interface Row { user: { id: string; name: string; rollNumber: string | null; batch: string | null }; session: (ExamView & { totalViolations: number; laptopIp: string | null; phoneIp: string | null }) | null }
interface Monitor { contest: { id: string; title: string; startTime: string; endTime: string; secureMode: boolean; maxViolations: number }; rows: Row[] }
interface Ev { id: string; type: string; source: string; violation: boolean; detail: string | null; createdAt: string }

const STATE: Record<ExamState, { label: string; tone: "ok" | "warn" | "bad" | "muted" | "info"; order: number }> = {
  LOCKED: { label: "Locked", tone: "bad", order: 0 },
  PHONE_AWAY: { label: "Phone away", tone: "warn", order: 1 },
  APP_OFFLINE: { label: "App offline", tone: "warn", order: 2 },
  WAITING_PHONE: { label: "Linking phone", tone: "info", order: 3 },
  ACTIVE: { label: "Working", tone: "ok", order: 4 },
  ENDED: { label: "Finished", tone: "muted", order: 6 },
};
const EVENT: Record<string, string> = {
  EXAM_STARTED: "Exam opened", APP_RESTARTED: "App closed and opened again", APP_OFFLINE: "App lost contact", FINISHED: "Finished", FOCUS_LOST: "Left the exam window",
  FORBIDDEN_APP: "Forbidden program running", EXTRA_DISPLAY: "Extra screen connected", EMERGENCY_EXIT: "Emergency exit used", KEY_BLOCKED: "Blocked shortcut pressed",
  PHONE_LINKED: "Phone linked", PHONE_LEFT: "Phone left the exam screen", PHONE_OFFLINE: "Phone stopped responding", PHONE_RETURNED: "Phone back", LOGIN_ELSEWHERE: "Signed in on another device",
  LOCKED: "Exam locked", UNLOCKED: "Unlocked", PHONE_RESET: "Phone unlinked", ENDED_BY_FACULTY: "Ended by faculty", REOPENED: "Reopened",
};

export default function ExamMonitor() {
  const { id } = useParams();
  const data = useAsync(() => get<Monitor>(`/proctor/contests/${id}/monitor`), [id]);
  const [open, setOpen] = useState<Row | null>(null);
  const [events, setEvents] = useState<Ev[] | null>(null);
  const [error, setError] = useState("");
  const { reload } = data;

  useEffect(() => { const t = setInterval(() => reload(true), 4000); return () => clearInterval(t); }, [reload]);
  const openId = open?.session?.id;
  useEffect(() => {
    if (!openId) return;
    setEvents(null);
    const load = () => get<Ev[]>(`/proctor/sessions/${openId}/events`).then(setEvents).catch((e) => setError(errorMessage(e)));
    load();
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [openId]);

  const act = async (r: Row, action: string, ask?: string) => {
    if (ask && !confirm(ask)) return;
    setError("");
    try { await post(`/proctor/sessions/${r.session!.id}/${action}`); await reload(true); } catch (e) { setError(errorMessage(e)); }
  };

  if (!data.data) return data.error ? <ErrorBox message={data.error} onRetry={reload} /> : <Loading />;
  const { contest, rows } = data.data;
  const order = (r: Row) => (r.session ? STATE[r.session.state].order : 5);
  const sorted = [...rows].sort((a, b) => order(a) - order(b) || (a.user.rollNumber ?? a.user.name).localeCompare(b.user.rollNumber ?? b.user.name));
  const count = (s: ExamState[]) => rows.filter((r) => r.session && s.includes(r.session.state)).length;

  return (
    <>
      <Link to="/admin/contests" className="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-ink"><ArrowLeft className="h-4 w-4" /> Contests</Link>
      <PageHeader eyebrow="Live monitor" title={contest.title} subtitle={`${dateTime(contest.startTime)} to ${dateTime(contest.endTime)}. An exam locks after ${contest.maxViolations} violations. Updates every few seconds.`} />
      {(error || data.error) && <div className="mb-4"><Notice tone="bad">{error || data.error}</Notice></div>}
      {!contest.secureMode && <div className="mb-4"><Notice tone="warn">Secure mode is off for this contest, so devices are not monitored.</Notice></div>}
      <div className="mb-4 flex flex-wrap gap-2 text-sm">
        <Badge tone="ok">{count(["ACTIVE"])} working</Badge><Badge tone="warn">{count(["PHONE_AWAY", "APP_OFFLINE", "WAITING_PHONE"])} paused</Badge>
        <Badge tone="bad">{count(["LOCKED"])} locked</Badge><Badge>{count(["ENDED"])} finished</Badge><Badge>{rows.filter((r) => !r.session).length} not started</Badge>
      </div>
      <div className="card overflow-x-auto">
        {!rows.length ? <Empty icon={Users} title="Nobody has registered yet" /> : (
          <table className="w-full">
            <thead><tr className="border-b border-line">{["Student", "State", "Violations", "Devices", ""].map((h) => <th key={h} className="table-head">{h}</th>)}</tr></thead>
            <tbody>{sorted.map((r) => {
              const s = r.session;
              return (
                <tr key={r.user.id} className="border-b border-line/60 last:border-0">
                  <td className="table-cell"><button className="text-left font-semibold hover:text-brand disabled:hover:text-ink" disabled={!s} onClick={() => setOpen(r)}>{r.user.name}</button><div className="text-xs text-muted">{r.user.rollNumber ?? "—"} · {r.user.batch ?? "no batch"}</div></td>
                  <td className="table-cell">{s ? <Badge tone={STATE[s.state].tone}>{STATE[s.state].label}</Badge> : <Badge>Not started</Badge>}</td>
                  <td className="table-cell">{s ? <button className={s.totalViolations ? "font-semibold text-warn underline" : "text-muted"} onClick={() => setOpen(r)}>{s.violationCount} of {contest.maxViolations}{s.totalViolations !== s.violationCount ? ` (${s.totalViolations} in all)` : ""}</button> : "—"}</td>
                  <td className="table-cell text-xs text-muted">{s && <><div className="flex items-center gap-1.5"><Laptop className="h-3.5 w-3.5" /> {s.laptopDevice}</div><div className="mt-1 flex items-center gap-1.5"><Smartphone className="h-3.5 w-3.5" /> {s.phoneDevice ?? "not linked"}</div></>}</td>
                  <td className="table-cell"><div className="flex justify-end gap-1">{s && (s.endedAt ? (
                    <button className="btn-secondary" onClick={() => act(r, "reopen", `Let ${r.user.name} back into the exam?`)}><RotateCcw className="h-4 w-4" /> Reopen</button>
                  ) : <>
                    {s.state === "LOCKED" ? <button className="btn-primary" onClick={() => act(r, "unlock")}><Unlock className="h-4 w-4" /> Unlock</button>
                      : <button className="btn-ghost px-2" title="Lock" onClick={() => act(r, "lock", `Lock the exam of ${r.user.name}?`)}><Lock className="h-4 w-4" /></button>}
                    <button className="btn-ghost px-2" title="Unlink phone (to use another one)" onClick={() => act(r, "reset-phone", `Unlink the phone of ${r.user.name}? They will need to scan a new code.`)}><Smartphone className="h-4 w-4" /></button>
                    <button className="btn-ghost px-2 hover:text-bad" title="End exam" onClick={() => act(r, "end", `End the exam of ${r.user.name} now?`)}><SquareX className="h-4 w-4" /></button>
                  </>)}</div></td>
                </tr>
              );
            })}</tbody>
          </table>
        )}
      </div>
      {open?.session && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/60" onClick={() => setOpen(null)}>
          <div className="h-full w-full max-w-md overflow-y-auto border-l border-line bg-panel p-5" onClick={(e) => e.stopPropagation()}>
            <div className="mb-4 flex items-start justify-between"><div><b>{open.user.name}</b><div className="text-xs text-muted">Laptop {open.session.laptopIp ?? "?"} · Phone {open.session.phoneIp ?? "not linked"}</div></div><button className="btn-ghost" onClick={() => setOpen(null)}>Close</button></div>
            {!events ? <Loading /> : events.map((e) => (
              <div key={e.id} className="border-b border-line/60 py-2.5 text-sm">
                <div className="flex justify-between gap-3"><span className={e.violation ? "font-semibold text-warn" : ""}>{EVENT[e.type] ?? e.type}</span><span className="whitespace-nowrap text-xs text-muted" title={timeAgo(e.createdAt)}>{new Date(e.createdAt).toLocaleTimeString()}</span></div>
                {e.detail && <div className="text-xs text-muted">{e.detail}</div>}
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
