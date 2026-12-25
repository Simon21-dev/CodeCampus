import clsx from "clsx";
import { CheckCircle2, ChevronDown, Clock, Cpu, EyeOff, FlaskConical, MessageSquare, Play, RotateCcw, Send, Sparkles, Terminal } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { errorMessage, get, post } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import { LANG_LABEL, timeAgo } from "../lib/format";
import { waitForRun, waitForSubmission } from "../lib/judge";
import { loadLanguages } from "../lib/languages";
import type { Language, Paged, Problem, RunResult, Submission, SubmissionRow } from "../lib/types";
import { useServerConfig } from "../lib/serverConfig";
import AiHelp from "./AiHelp";
import CodeEditor from "./CodeEditor";
import DiscussionPanel from "./DiscussionPanel";
import Markdown from "./Markdown";
import { RunResultView, SubmissionResultView } from "./ResultPanel";
import { Badge, Notice, Spinner, Tabs, VerdictBadge } from "./ui";

type LeftTab = "description" | "submissions" | "discussion" | "ai";
type ConsoleTab = "testcases" | "result";

/** Drafts are kept per person (lab computers are shared) and per contest (an exam starts from a clean editor). */
const storageKey = (userId: string, scope: string, problemId: string, lang: string) => `cc:code:${userId}:${scope}:${problemId}:${lang}`;

function Samples({ problem }: { problem: Problem }) {
  return (
    <div className="space-y-4">
      {problem.samples.map((s, i) => (
        <div key={s.id} className="rounded-lg border border-line bg-[#0d1018]">
          <div className="border-b border-line px-3 py-1.5 text-xs font-bold text-muted">Example {i + 1}</div>
          <div className="grid gap-px md:grid-cols-2">
            <div className="p-3"><div className="mb-1 text-[11px] font-bold uppercase tracking-wider text-muted">Input</div><pre className="whitespace-pre-wrap font-mono text-xs">{s.input}</pre></div>
            <div className="p-3 md:border-l md:border-line"><div className="mb-1 text-[11px] font-bold uppercase tracking-wider text-muted">Output</div><pre className="whitespace-pre-wrap font-mono text-xs">{s.expectedOutput}</pre></div>
          </div>
          {s.explanation && <div className="border-t border-line px-3 py-2 text-xs text-[#c9cee0]"><b className="text-muted">Explanation: </b>{s.explanation}</div>}
        </div>
      ))}
      {problem.hiddenCount > 0 && (
        <div className="flex items-center gap-2 text-xs text-muted"><EyeOff className="h-3.5 w-3.5" /> Plus {problem.hiddenCount} hidden test case{problem.hiddenCount > 1 ? "s" : ""} used when you submit.</div>
      )}
    </div>
  );
}

function SubmissionsTab({ problemId, contestId, refreshKey, onOpen }: { problemId: string; contestId?: string; refreshKey: number; onOpen: (id: string) => void }) {
  const { user } = useAuth();
  const [rows, setRows] = useState<SubmissionRow[] | null>(null);
  useEffect(() => {
    if (!user) return;
    get<Paged<SubmissionRow>>(`/submissions?problemId=${problemId}${contestId ? `&contestId=${contestId}` : ""}&limit=30`).then((p) => setRows(p.rows)).catch(() => setRows([]));
  }, [problemId, contestId, refreshKey, user]);
  if (!user) return <p className="p-4 text-sm text-muted">Sign in to see your submissions.</p>;
  if (!rows) return <div className="flex justify-center p-6"><Spinner /></div>;
  if (!rows.length) return <p className="p-4 text-sm text-muted">No submissions yet.</p>;
  return (
    <table className="w-full">
      <thead><tr className="border-b border-line"><th className="table-head">Verdict</th><th className="table-head">Language</th><th className="table-head">Tests</th><th className="table-head">Time</th><th className="table-head">When</th></tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id} className="cursor-pointer border-b border-line/60 hover:bg-panel2" onClick={() => onOpen(r.id)}>
            <td className="table-cell"><VerdictBadge verdict={r.verdict} /></td>
            <td className="table-cell text-muted">{LANG_LABEL[r.language]}</td>
            <td className="table-cell text-muted">{r.passedCount}/{r.totalCount}</td>
            <td className="table-cell text-muted">{r.runtimeMs ?? "—"} ms</td>
            <td className="table-cell text-muted">{timeAgo(r.createdAt)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function ProblemSolver({ problem, contestId, header }: { problem: Problem; contestId?: string; header?: React.ReactNode }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const config = useServerConfig();
  const draftKey = (l: string) => storageKey(user?.id ?? "guest", contestId ?? "practice", problem.id, l);
  const [languages, setLanguages] = useState<Language[]>([]);
  const allowed = useMemo(() => languages.filter((l) => !problem.languages.length || problem.languages.includes(l.id)), [languages, problem.languages]);
  const [lang, setLang] = useState(() => localStorage.getItem("cc:lang") || "cpp");
  const [code, setCode] = useState("");
  const [left, setLeft] = useState<LeftTab>("description");
  const [consoleTab, setConsoleTab] = useState<ConsoleTab>("testcases");
  const [useCustom, setUseCustom] = useState(false);
  const [customInput, setCustomInput] = useState(problem.samples[0]?.input ?? "");
  const [busy, setBusy] = useState<"run" | "submit" | null>(null);
  const [run, setRun] = useState<RunResult | null>(null);
  const [submission, setSubmission] = useState<Submission | null>(null);
  const [error, setError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => { loadLanguages().then(setLanguages).catch((e) => setError(errorMessage(e))); }, []);

  const starterFor = useCallback((id: string) => problem.starterCode?.[id] ?? languages.find((l) => l.id === id)?.starter ?? "", [problem.starterCode, languages]);

  // Pick an allowed language and restore the draft for (problem, language).
  useEffect(() => {
    if (!allowed.length) return;
    const effective = allowed.some((l) => l.id === lang) ? lang : allowed[0].id;
    if (effective !== lang) { setLang(effective); return; }
    setCode(localStorage.getItem(draftKey(effective)) ?? starterFor(effective));
  }, [allowed, lang, problem.id, contestId, user?.id, starterFor]); // eslint-disable-line react-hooks/exhaustive-deps

  const updateCode = (v: string) => { setCode(v); localStorage.setItem(draftKey(lang), v); };
  const changeLang = (id: string) => { setLang(id); localStorage.setItem("cc:lang", id); };
  const resetCode = () => { if (confirm("Replace your code with the starter template?")) updateCode(starterFor(lang)); };

  async function doRun() {
    if (!user) return navigate("/login");
    setBusy("run"); setError(""); setConsoleTab("result"); setSubmission(null); setRun(null);
    try {
      const { id } = await post<{ id: string }>("/submissions/run", { problemId: problem.id, language: lang, code, customInput: useCustom ? customInput : null });
      setRun(await waitForRun(id));
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(null); }
  }

  async function doSubmit() {
    if (!user) return navigate("/login");
    setBusy("submit"); setError(""); setConsoleTab("result"); setRun(null);
    try {
      const { id } = await post<{ id: string }>("/submissions", { problemId: problem.id, language: lang, code, contestId: contestId ?? null });
      setSubmission({ id, verdict: "PENDING", results: null, passedCount: 0, totalCount: problem.totalTestCount } as unknown as Submission);
      const final = await waitForSubmission(id, (s) => setSubmission(s));
      setSubmission(final);
      setRefreshKey((k) => k + 1);
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(null); }
  }

  async function openSubmission(id: string) {
    const s = await get<Submission>(`/submissions/${id}`);
    setSubmission(s); setRun(null); setConsoleTab("result");
    if (confirm("Load this submission's code into the editor?")) { changeLang(s.language); updateCode(s.code); }
  }

  // Ctrl/Cmd+Enter = run, Ctrl/Cmd+Shift+Enter = submit
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && !busy) { e.preventDefault(); e.shiftKey ? doSubmit() : doRun(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const leftTabs: Array<{ id: LeftTab; label: React.ReactNode }> = [
    { id: "description", label: "Description" },
    { id: "submissions", label: "Submissions" },
    ...(!contestId && !problem.activeContest && config?.ai && user ? [{ id: "ai" as LeftTab, label: <span className="flex items-center gap-1.5"><Sparkles className="h-3.5 w-3.5" /> AI help</span> }] : []),
    ...(!contestId ? [{ id: "discussion" as LeftTab, label: <span className="flex items-center gap-1.5"><MessageSquare className="h-3.5 w-3.5" /> Discussion</span> }] : []),
  ];

  return (
    <div className="flex flex-col gap-4 lg:h-[calc(100vh-56px)]">
      {header}
      <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        {/* Left: statement / submissions / chat */}
        <section className="card flex min-h-[420px] flex-col overflow-hidden">
          <Tabs tabs={leftTabs} value={left} onChange={setLeft} />
          <div className={clsx("min-h-0 flex-1", left === "discussion" ? "" : "overflow-y-auto")}>
            {left === "description" && (
              <div className="space-y-6 p-5">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="font-display text-2xl font-bold">{problem.title}</h1>
                    {problem.solved && <Badge tone="ok"><CheckCircle2 className="h-3 w-3" /> Solved</Badge>}
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted">
                    <Badge tone="brand">{problem.topic}</Badge>
                    {problem.tags.map((t) => <span key={t} className="chip">{t}</span>)}
                    <span className="flex items-center gap-1"><Clock className="h-3.5 w-3.5" /> {problem.timeLimitMs / 1000}s</span>
                    <span className="flex items-center gap-1"><Cpu className="h-3.5 w-3.5" /> {problem.memoryLimitMb} MB</span>
                    {problem.stats.submissions > 0 && <span>{problem.stats.acceptanceRate}% acceptance</span>}
                  </div>
                </div>
                <Markdown>{problem.statement}</Markdown>
                {problem.inputFormat && <div><h3 className="mb-1 font-display font-semibold">Input</h3><Markdown>{problem.inputFormat}</Markdown></div>}
                {problem.outputFormat && <div><h3 className="mb-1 font-display font-semibold">Output</h3><Markdown>{problem.outputFormat}</Markdown></div>}
                {problem.constraints && <div><h3 className="mb-1 font-display font-semibold">Constraints</h3><Markdown>{problem.constraints}</Markdown></div>}
                <div><h3 className="mb-2 font-display font-semibold">Examples</h3><Samples problem={problem} /></div>
                <p className="text-xs text-muted">Read from standard input and write to standard output. {{ EXACT: "Output is compared line by line; trailing spaces are ignored.", DECIMAL: `Numbers may differ from the exact answer by up to ${problem.checkerTolerance}.`, MULTIPLE: "Some tests have more than one correct answer; any of them is accepted.", CUSTOM: "More than one answer can be correct; a checker program verifies yours." }[problem.checkerType]}</p>
              </div>
            )}
            {left === "submissions" && <SubmissionsTab problemId={problem.id} contestId={contestId} refreshKey={refreshKey} onOpen={openSubmission} />}
            {left === "ai" && <AiHelp problemId={problem.id} language={lang} code={code} />}
            {left === "discussion" && <DiscussionPanel problemId={problem.id} />}
          </div>
        </section>

        {/* Right: editor + console */}
        <section className="flex min-h-0 flex-col gap-4">
          <div className="card flex min-h-[380px] flex-1 flex-col overflow-hidden">
            <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2">
              <div className="relative">
                <select value={lang} onChange={(e) => changeLang(e.target.value)}
                  className="appearance-none rounded-md border border-line bg-panel2 py-1.5 pl-3 pr-8 text-sm font-semibold outline-none focus:border-brand/60">
                  {allowed.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
                </select>
                <ChevronDown className="pointer-events-none absolute right-2 top-2 h-4 w-4 text-muted" />
              </div>
              <div className="flex items-center gap-2">
                <button className="btn-ghost px-2" title="Reset to starter code" onClick={resetCode}><RotateCcw className="h-4 w-4" /></button>
                <button className="btn-secondary" disabled={!!busy} onClick={doRun} title="Run on samples (Ctrl+Enter)">
                  {busy === "run" ? <Spinner /> : <Play className="h-4 w-4" />} Run
                </button>
                <button className="btn-primary" disabled={!!busy} onClick={doSubmit} title="Submit against all tests (Ctrl+Shift+Enter)">
                  {busy === "submit" ? <Spinner /> : <Send className="h-4 w-4" />} Submit
                </button>
              </div>
            </div>
            <div className="min-h-0 flex-1"><CodeEditor language={lang} value={code} onChange={updateCode} /></div>
          </div>

          <div className="card flex max-h-[45vh] min-h-[220px] flex-col overflow-hidden">
            <Tabs tabs={[
              { id: "testcases" as ConsoleTab, label: <span className="flex items-center gap-1.5"><FlaskConical className="h-3.5 w-3.5" /> Test input</span> },
              { id: "result" as ConsoleTab, label: <span className="flex items-center gap-1.5"><Terminal className="h-3.5 w-3.5" /> Result</span> },
            ]} value={consoleTab} onChange={setConsoleTab} />
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              {error && <div className="mb-3"><Notice tone="bad">{error}</Notice></div>}
              {consoleTab === "testcases" && (
                <div className="space-y-3">
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={useCustom} onChange={(e) => setUseCustom(e.target.checked)} className="accent-[#9b82ff]" />
                    Run with custom input instead of the {problem.samples.length} sample case{problem.samples.length === 1 ? "" : "s"}
                  </label>
                  {useCustom ? (
                    <textarea className="input min-h-[110px] font-mono text-xs" value={customInput} onChange={(e) => setCustomInput(e.target.value)} placeholder="Type stdin here…" />
                  ) : (
                    <p className="text-sm text-muted"><b className="text-ink">Run</b> checks your code against the visible examples. <b className="text-ink">Submit</b> grades it against all {problem.totalTestCount} test cases, including hidden ones.</p>
                  )}
                </div>
              )}
              {consoleTab === "result" && (
                busy === "run" ? <div className="flex items-center gap-2 text-sm text-muted"><Spinner /> Compiling and running in the sandbox…</div>
                : run ? <RunResultView run={run} />
                : submission ? <SubmissionResultView sub={submission} />
                : <p className="text-sm text-muted">Run or submit your code to see results here.</p>
              )}
            </div>
          </div>
          {!user && <Notice>You are browsing as a guest. <Link to="/login" className="font-semibold underline">Sign in</Link> to run and submit code.</Notice>}
        </section>
      </div>
    </div>
  );
}
