import clsx from "clsx";
import { CheckCircle2, Clock, Cpu, EyeOff, XCircle } from "lucide-react";
import { useState } from "react";
import { VERDICT_LABEL, VERDICT_SHORT, verdictTone } from "../lib/format";
import type { RunResult, Submission, Verdict } from "../lib/types";
import { Badge, VerdictBadge } from "./ui";

const Pre = ({ label, text, tone }: { label: string; text: string; tone?: "bad" }) => (
  <div>
    <div className="mb-1 text-[11px] font-bold uppercase tracking-wider text-muted">{label}</div>
    <pre className={clsx("max-h-48 overflow-auto whitespace-pre-wrap rounded-lg border border-line bg-[#0d1018] p-3 font-mono text-xs", tone === "bad" ? "text-bad" : "text-[#c9cee0]")}>
      {text === "" ? <span className="italic text-muted">(empty)</span> : text}
    </pre>
  </div>
);

const Usage = ({ timeMs, memoryKb }: { timeMs: number | null; memoryKb: number | null }) => (
  <span className="flex items-center gap-3 text-xs text-muted">
    <span className="flex items-center gap-1"><Clock className="h-3.5 w-3.5" /> {timeMs ?? 0} ms</span>
    <span className="flex items-center gap-1"><Cpu className="h-3.5 w-3.5" /> {((memoryKb ?? 0) / 1024).toFixed(1)} MB</span>
  </span>
);

function caseTab(v: Verdict) {
  const tone = verdictTone(v);
  return tone === "ok" ? "border-ok/40 text-ok" : tone === "muted" ? "border-line text-muted" : tone === "info" ? "border-info/40 text-info" : "border-bad/40 text-bad";
}

/** Result of "Run" (visible samples or custom input). */
export function RunResultView({ run }: { run: RunResult }) {
  const [sel, setSel] = useState(0);
  const r = run.result;
  if (!r) return null;
  if (r.verdict === "COMPILATION_ERROR" || (r.compileOutput && !r.tests.length)) {
    return <div className="space-y-3"><VerdictBadge verdict={r.verdict} /><Pre label="Compiler output" text={r.compileOutput ?? ""} tone="bad" /></div>;
  }
  const t = r.tests[sel];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <VerdictBadge verdict={r.verdict} />
          {r.tests.some((x) => x.expected !== null) && <span className="text-xs text-muted">{r.passedCount}/{r.totalCount} sample cases passed</span>}
        </div>
        <Usage timeMs={r.runtimeMs} memoryKb={r.memoryKb} />
      </div>
      <div className="flex flex-wrap gap-2">
        {r.tests.map((x, i) => (
          <button key={x.id} onClick={() => setSel(i)}
            className={clsx("rounded-md border px-2.5 py-1 text-xs font-semibold", caseTab(x.verdict), sel === i ? "bg-panel2" : "bg-transparent opacity-80")}>
            {x.id === "custom" ? "Custom input" : `Case ${i + 1}`} · {VERDICT_SHORT[x.verdict]}
          </button>
        ))}
      </div>
      {t && (
        <div className="grid gap-3 md:grid-cols-2">
          <Pre label="Input" text={t.input} />
          <Pre label="Your output" text={t.stdout} />
          {t.expected !== null && <Pre label="Expected output" text={t.expected} />}
          {t.stderr && <Pre label="Error output (stderr)" text={t.stderr} tone="bad" />}
        </div>
      )}
    </div>
  );
}

/** Result of a graded submission: visible cases in detail, hidden cases as pass/fail only. */
export function SubmissionResultView({ sub }: { sub: Submission }) {
  const results = sub.results ?? [];
  const firstFailedVisible = results.findIndex((t) => !t.hidden && t.verdict !== "ACCEPTED");
  const [sel, setSel] = useState(firstFailedVisible >= 0 ? firstFailedVisible : -1);
  const pending = sub.verdict === "PENDING" || sub.verdict === "RUNNING";
  const visible = results.filter((t) => !t.hidden);
  const hidden = results.filter((t) => t.hidden);
  const t = sel >= 0 ? results[sel] : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          {sub.verdict === "ACCEPTED" ? <CheckCircle2 className="h-6 w-6 text-ok" /> : pending ? null : <XCircle className="h-6 w-6 text-bad" />}
          <div>
            <div className={clsx("font-display text-lg font-bold", sub.verdict === "ACCEPTED" ? "text-ok" : pending ? "text-info" : "text-bad")}>
              {pending ? (sub.verdict === "PENDING" ? "Waiting in queue…" : "Running tests…") : VERDICT_LABEL[sub.verdict]}
            </div>
            {!pending && <div className="text-xs text-muted">{sub.passedCount} / {sub.totalCount} test cases passed · score {sub.score}%</div>}
          </div>
        </div>
        {!pending && sub.verdict !== "COMPILATION_ERROR" && <Usage timeMs={sub.runtimeMs} memoryKb={sub.memoryKb} />}
      </div>

      {sub.verdict === "COMPILATION_ERROR" && <Pre label="Compiler output" text={sub.compileOutput ?? ""} tone="bad" />}
      {sub.verdict === "INTERNAL_ERROR" && sub.compileOutput && <Pre label="Details" text={sub.compileOutput} tone="bad" />}

      {results.length > 0 && (
        <>
          <div>
            <div className="mb-2 text-[11px] font-bold uppercase tracking-wider text-muted">Sample test cases</div>
            <div className="flex flex-wrap gap-2">
              {visible.map((x) => (
                <button key={x.index} onClick={() => setSel(x.index - 1)}
                  className={clsx("rounded-md border px-2.5 py-1 text-xs font-semibold", caseTab(x.verdict), sel === x.index - 1 ? "bg-panel2" : "")}>
                  Case {x.index} · {VERDICT_SHORT[x.verdict]}
                </button>
              ))}
            </div>
          </div>
          {hidden.length > 0 && (
            <div>
              <div className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-muted"><EyeOff className="h-3.5 w-3.5" /> Hidden test cases</div>
              <div className="flex flex-wrap gap-1.5">
                {hidden.map((x) => (
                  <span key={x.index} title={`${VERDICT_LABEL[x.verdict]} · ${x.timeMs} ms`}
                    className={clsx("grid h-7 min-w-[2.75rem] place-items-center rounded-md border px-1.5 font-mono text-[11px] font-bold", caseTab(x.verdict))}>
                    {VERDICT_SHORT[x.verdict]}
                  </span>
                ))}
              </div>
              <p className="mt-2 text-xs text-muted">Hidden inputs and expected outputs are never shown — just like a real assessment.</p>
            </div>
          )}
          {t && !t.hidden && (
            <div className="grid gap-3 md:grid-cols-2">
              <Pre label="Input" text={t.input ?? ""} />
              <Pre label="Your output" text={t.actual ?? ""} />
              <Pre label="Expected output" text={t.expected ?? ""} />
              {t.stderr ? <Pre label="Error output (stderr)" text={t.stderr} tone="bad" /> : null}
            </div>
          )}
        </>
      )}
      {pending && <Badge tone="info">Your code is running in an isolated Docker container</Badge>}
    </div>
  );
}
