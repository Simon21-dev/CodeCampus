import clsx from "clsx";
import { ArrowLeft, Eye, EyeOff, Plus, Sparkles, Trash2, Wand2 } from "lucide-react";
import { FormEvent, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ApiError, errorMessage, get, post, put } from "../../lib/api";
import { waitForRun } from "../../lib/judge";
import { loadLanguages } from "../../lib/languages";
import type { CheckerType, Language, ProblemFull, TestCaseInput } from "../../lib/types";
import CodeEditor from "../../components/CodeEditor";
import Markdown from "../../components/Markdown";
import { Badge, Field, Loading, Notice, PageHeader, Spinner } from "../../components/ui";

const blankCase = (hidden: boolean): TestCaseInput => ({ input: "", expectedOutput: "", isHidden: hidden, explanation: "" });

const CHECKER_EXAMPLE = `import json, sys

t = json.load(sys.stdin)   # t["input"], t["expected"], t["output"]
nums = list(map(int, t["output"].split()))

# Example: any two numbers that add up to the target are correct.
target = int(t["input"].split()[0])
print("OK" if len(nums) == 2 and sum(nums) == target else "WRONG")
`;

const EMPTY = {
  title: "", slug: "", statement: "", inputFormat: "", outputFormat: "", constraints: "", topic: "General", tags: "",
  checkerType: "EXACT" as CheckerType, checkerTolerance: 0.000001, checkerLanguage: "python", checkerCode: "",
  timeLimitMs: 2000, memoryLimitMb: 256, languages: [] as string[], isPublished: false,
  testCases: [blankCase(false), blankCase(false), blankCase(false), blankCase(true), blankCase(true)],
};

export default function ProblemEditor() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [form, setForm] = useState(EMPTY);
  const [languages, setLanguages] = useState<Language[]>([]);
  const [loading, setLoading] = useState(!!id);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<{ message: string; details?: Array<{ path: string; message: string }> } | null>(null);
  const [preview, setPreview] = useState(false);
  const [ref, setRef] = useState({ language: "cpp", code: "" });
  const [generating, setGenerating] = useState(false);
  const [genMsg, setGenMsg] = useState<{ tone: "ok" | "bad" | "warn"; text: string } | null>(null);

  useEffect(() => { loadLanguages().then((ls) => { setLanguages(ls); setRef((r) => ({ ...r, code: r.code || (ls.find((l) => l.id === r.language)?.starter ?? "") })); }); }, []);
  useEffect(() => {
    if (!id) return;
    get<ProblemFull>(`/problems/${id}/full`).then((p) => {
      setForm({
        title: p.title, slug: p.slug, statement: p.statement, inputFormat: p.inputFormat, outputFormat: p.outputFormat, constraints: p.constraints,
        topic: p.topic, tags: p.tags.join(", "), timeLimitMs: p.timeLimitMs, memoryLimitMb: p.memoryLimitMb, languages: p.languages,
        checkerType: p.checkerType, checkerTolerance: p.checkerTolerance, checkerLanguage: p.checkerLanguage ?? "python", checkerCode: p.checkerCode ?? "",
        isPublished: p.isPublished, testCases: p.testCases.map((t) => ({ input: t.input, expectedOutput: t.expectedOutput, isHidden: t.isHidden, explanation: t.explanation ?? "" })),
      });
    }).catch((e) => setError({ message: errorMessage(e) })).finally(() => setLoading(false));
  }, [id]);

  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));
  const setCase = (i: number, patch: Partial<TestCaseInput>) => set("testCases", form.testCases.map((t, j) => (j === i ? { ...t, ...patch } : t)));
  const visibleCount = form.testCases.filter((t) => !t.isHidden).length;
  const hiddenCount = form.testCases.length - visibleCount;

  async function generateOutputs() {
    setGenerating(true); setGenMsg(null);
    try {
      const inputs = form.testCases.map((t) => t.input);
      const { id: runId } = await post<{ id: string }>("/problems/tools/generate-outputs", { language: ref.language, code: ref.code, inputs, timeLimitMs: form.timeLimitMs });
      const run = await waitForRun(runId);
      const r = run.result!;
      if (r.compileOutput) { setGenMsg({ tone: "bad", text: `Reference solution failed to compile:\n${r.compileOutput}` }); return; }
      const failed = r.tests.map((t, i) => (t.verdict !== "EXECUTED" ? i + 1 : 0)).filter(Boolean);
      const truncated = r.tests.map((t, i) => (t.stdout.endsWith("…(truncated)") ? i + 1 : 0)).filter(Boolean);
      set("testCases", form.testCases.map((tc, i) => {
        const t = r.tests[i];
        return t && t.verdict === "EXECUTED" && !truncated.includes(i + 1) ? { ...tc, expectedOutput: t.stdout } : tc;
      }));
      if (failed.length || truncated.length) {
        setGenMsg({ tone: "warn", text: `Filled ${r.tests.length - failed.length - truncated.length} case(s). ${failed.length ? `Cases ${failed.join(", ")} failed (${r.tests.find((t) => t.verdict !== "EXECUTED")?.verdict}). ` : ""}${truncated.length ? `Cases ${truncated.join(", ")} produce more than 60 KB of output; paste those manually.` : ""}` });
      } else setGenMsg({ tone: "ok", text: `Expected outputs generated for all ${r.tests.length} test cases (max ${r.runtimeMs} ms).` });
    } catch (e) { setGenMsg({ tone: "bad", text: errorMessage(e) }); } finally { setGenerating(false); }
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    setSaving(true); setError(null);
    const body = {
      ...form,
      slug: form.slug || undefined,
      ...(form.checkerType === "CUSTOM" ? {} : { checkerLanguage: null, checkerCode: null }),
      tags: form.tags.split(",").map((t) => t.trim()).filter(Boolean),
      testCases: form.testCases.map((t) => ({ ...t, explanation: t.explanation || null })),
    };
    try {
      if (id) await put(`/problems/${id}`, body); else await post("/problems", body);
      navigate("/admin/problems");
    } catch (err) {
      setError({ message: errorMessage(err), details: err instanceof ApiError ? (err.details as Array<{ path: string; message: string }>) : undefined });
      window.scrollTo({ top: 0, behavior: "smooth" });
    } finally { setSaving(false); }
  }

  if (loading) return <Loading />;

  return (
    <form onSubmit={save}>
      <Link to="/admin/problems" className="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-ink"><ArrowLeft className="h-4 w-4" /> Problem bank</Link>
      <PageHeader eyebrow="Faculty" title={id ? "Edit problem" : "New problem"} subtitle="Programs read from stdin and write to stdout. Give students 1–5 visible sample cases and keep the rest hidden."
        actions={<>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-[#9b82ff]" checked={form.isPublished} onChange={(e) => set("isPublished", e.target.checked)} /> Published for practice</label>
          <button className="btn-primary" disabled={saving}>{saving && <Spinner />} Save problem</button>
        </>} />
      {error && (
        <div className="mb-4"><Notice tone="bad"><b>{error.message}</b>{error.details && error.details.length > 1 && <ul className="mt-1 list-disc pl-5">{error.details.map((d, i) => <li key={i}>{d.path}: {d.message}</li>)}</ul>}</Notice></div>
      )}

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="card space-y-4 p-5 xl:col-span-2">
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Title"><input className="input" required value={form.title} onChange={(e) => set("title", e.target.value)} /></Field>
            <Field label="Slug (optional)" hint="Auto-generated from the title if empty."><input className="input font-mono" value={form.slug} onChange={(e) => set("slug", e.target.value)} placeholder="maximum-subarray-sum" /></Field>
          </div>
          <div>
            <div className="mb-1.5 flex items-center justify-between"><span className="label mb-0">Statement (Markdown)</span>
              <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={() => setPreview(!preview)}>{preview ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />} {preview ? "Edit" : "Preview"}</button></div>
            {preview ? <div className="min-h-[200px] rounded-lg border border-line p-4"><Markdown>{form.statement || "_Nothing yet_"}</Markdown></div>
              : <textarea className="input min-h-[200px] font-mono text-xs" required value={form.statement} onChange={(e) => set("statement", e.target.value)} placeholder="Describe the task. **Markdown** and `code` are supported." />}
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            <Field label="Input format"><textarea className="input min-h-[90px] text-xs" value={form.inputFormat} onChange={(e) => set("inputFormat", e.target.value)} /></Field>
            <Field label="Output format"><textarea className="input min-h-[90px] text-xs" value={form.outputFormat} onChange={(e) => set("outputFormat", e.target.value)} /></Field>
            <Field label="Constraints"><textarea className="input min-h-[90px] text-xs" value={form.constraints} onChange={(e) => set("constraints", e.target.value)} /></Field>
          </div>
        </div>

        <div className="card space-y-4 p-5">
          <Field label="Topic" hint="Used for topic-wise analytics."><input className="input" value={form.topic} onChange={(e) => set("topic", e.target.value)} /></Field>
          <Field label="Tags" hint="Comma separated."><input className="input" value={form.tags} onChange={(e) => set("tags", e.target.value)} placeholder="arrays, dp" /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Time limit (ms)" hint="Java/JS ×2, Python ×3"><input className="input" type="number" min={250} max={10000} step={250} value={form.timeLimitMs} onChange={(e) => set("timeLimitMs", Number(e.target.value))} /></Field>
            <Field label="Memory (MB)"><input className="input" type="number" min={32} max={1024} value={form.memoryLimitMb} onChange={(e) => set("memoryLimitMb", Number(e.target.value))} /></Field>
          </div>
          <div>
            <span className="label">Allowed languages</span>
            <div className="grid grid-cols-2 gap-1.5">
              {languages.map((l) => (
                <label key={l.id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" className="accent-[#9b82ff]" checked={form.languages.includes(l.id)}
                    onChange={(e) => set("languages", e.target.checked ? [...form.languages, l.id] : form.languages.filter((x) => x !== l.id))} />
                  {l.label.split(" (")[0]}
                </label>
              ))}
            </div>
            <p className="mt-1 text-xs text-muted">{form.languages.length ? "" : "None selected = all languages allowed."}</p>
          </div>
        </div>
      </div>

      <div className="card mt-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <h3 className="font-display font-semibold">Test cases</h3>
            <p className="text-xs text-muted">
              <Badge tone={visibleCount >= 1 && visibleCount <= 5 ? "ok" : "bad"}>{visibleCount} visible</Badge>{" "}
              <Badge tone={hiddenCount >= 1 ? "ok" : "bad"}>{hiddenCount} hidden</Badge>{" "}
              Visible cases appear as examples; hidden cases are only used for grading.
            </p>
          </div>
          <div className="flex gap-2">
            <button type="button" className="btn-secondary" onClick={() => set("testCases", [...form.testCases, blankCase(false)])}><Plus className="h-4 w-4" /> Visible case</button>
            <button type="button" className="btn-secondary" onClick={() => set("testCases", [...form.testCases, blankCase(true)])}><Plus className="h-4 w-4" /> Hidden case</button>
          </div>
        </div>
        <div className="divide-y divide-line">
          {form.testCases.map((t, i) => (
            <div key={i} className={clsx("grid gap-3 p-4 lg:grid-cols-[110px_1fr_1fr]", t.isHidden && "bg-[#0d1018]/60")}>
              <div className="flex flex-row items-start gap-2 lg:flex-col">
                <b className="text-sm">#{i + 1}</b>
                <button type="button" onClick={() => setCase(i, { isHidden: !t.isHidden })}>
                  {t.isHidden ? <Badge tone="warn"><EyeOff className="h-3 w-3" /> Hidden</Badge> : <Badge tone="ok"><Eye className="h-3 w-3" /> Visible</Badge>}
                </button>
                <button type="button" className="text-muted hover:text-bad" title="Remove" onClick={() => set("testCases", form.testCases.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></button>
              </div>
              <Field label="Input (stdin)"><textarea className="input min-h-[80px] font-mono text-xs" value={t.input} onChange={(e) => setCase(i, { input: e.target.value })} /></Field>
              <Field label="Expected output"><textarea className="input min-h-[80px] font-mono text-xs" value={t.expectedOutput} onChange={(e) => setCase(i, { expectedOutput: e.target.value })} /></Field>
              {!t.isHidden && <div className="lg:col-start-2 lg:col-end-4"><input className="input text-xs" placeholder="Explanation shown under this example (optional)" value={t.explanation ?? ""} onChange={(e) => setCase(i, { explanation: e.target.value })} /></div>}
            </div>
          ))}
        </div>
      </div>

      <div className="card mt-4 overflow-hidden">
        <div className="flex flex-wrap items-end gap-4 px-5 py-4">
          <Field label="How answers are checked">
            <select className="input" value={form.checkerType} onChange={(e) => { const t = e.target.value as CheckerType; setForm({ ...form, checkerType: t, checkerCode: t === "CUSTOM" && !form.checkerCode ? CHECKER_EXAMPLE : form.checkerCode }); }}>
              <option value="EXACT">Exact text</option><option value="DECIMAL">Decimal numbers (small error allowed)</option><option value="MULTIPLE">Several accepted answers</option><option value="CUSTOM">Checker program</option>
            </select>
          </Field>
          {form.checkerType === "DECIMAL" && <Field label="Allowed error"><input className="input w-36" type="number" step="any" min="0.000000001" max={1} value={form.checkerTolerance} onChange={(e) => set("checkerTolerance", Number(e.target.value))} /></Field>}
          {form.checkerType === "CUSTOM" && <Field label="Checker language"><select className="input" value={form.checkerLanguage} onChange={(e) => set("checkerLanguage", e.target.value)}>{languages.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}</select></Field>}
          <p className="max-w-xl flex-1 text-xs text-muted">{{
            EXACT: "The output must match line by line. Trailing spaces are ignored.",
            DECIMAL: "Words must match. Numbers may differ by this much, or by this fraction of the answer when it is larger than 1.",
            MULTIPLE: "In “Expected output”, put a line containing only ---OR--- between the accepted answers.",
            CUSTOM: "Reads JSON with input, expected and output, and prints OK or WRONG. It runs in the same sandbox as student code. Students never see it.",
          }[form.checkerType]}</p>
        </div>
        {form.checkerType === "CUSTOM" && <div className="h-[260px] border-t border-line"><CodeEditor language={form.checkerLanguage} value={form.checkerCode} onChange={(v) => set("checkerCode", v)} /></div>}
      </div>

      <div className="card mt-4 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <h3 className="flex items-center gap-2 font-display font-semibold"><Sparkles className="h-4 w-4 text-brand" /> Generate expected outputs from a reference solution</h3>
            <p className="text-xs text-muted">Write a correct solution, and the sandbox runs it on every test input above to fill in the expected outputs. The reference code is not stored.</p>
          </div>
          <div className="flex items-center gap-2">
            <select className="input w-auto" value={ref.language} onChange={(e) => setRef({ language: e.target.value, code: languages.find((l) => l.id === e.target.value)?.starter ?? "" })}>
              {languages.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
            </select>
            <button type="button" className="btn-primary" onClick={generateOutputs} disabled={generating || !form.testCases.length}>{generating ? <Spinner /> : <Wand2 className="h-4 w-4" />} Generate outputs</button>
          </div>
        </div>
        {genMsg && <div className="px-5 pt-4"><Notice tone={genMsg.tone}><pre className="whitespace-pre-wrap font-sans">{genMsg.text}</pre></Notice></div>}
        <div className="h-[300px]"><CodeEditor language={ref.language} value={ref.code} onChange={(code) => setRef({ ...ref, code })} /></div>
      </div>
    </form>
  );
}
