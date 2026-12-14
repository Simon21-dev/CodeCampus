import clsx from "clsx";
import { ChevronDown, FilePlus2, Play, Save, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { del, errorMessage, get, post, put } from "../lib/api";
import { LANG_LABEL, timeAgo } from "../lib/format";
import { useAsync } from "../lib/hooks";
import { waitForRun } from "../lib/judge";
import { loadLanguages } from "../lib/languages";
import type { Language, RunResult } from "../lib/types";
import CodeEditor from "../components/CodeEditor";
import { Notice, PageHeader, Spinner, VerdictBadge } from "../components/ui";

interface SnippetMeta { id: string; title: string; language: string; updatedAt: string }
interface Snippet extends SnippetMeta { code: string; stdin: string }
const DRAFT = "cc:workspace:draft";

/**
 * Workspace: a personal coding playground. Write a program in any supported language,
 * run it with your own input in the same Docker sandbox as the judge, and save snippets.
 */
export default function Workspace() {
  const [languages, setLanguages] = useState<Language[]>([]);
  const saved = JSON.parse(localStorage.getItem(DRAFT) ?? "null") as Partial<Snippet> | null;
  const [current, setCurrent] = useState<{ id?: string; title: string; language: string; code: string; stdin: string }>({
    id: saved?.id, title: saved?.title ?? "Untitled", language: saved?.language ?? "python", code: saved?.code ?? "", stdin: saved?.stdin ?? "",
  });
  const snippets = useAsync(() => get<SnippetMeta[]>("/workspace/snippets"), []);
  const [running, setRunning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<RunResult | null>(null);
  const [error, setError] = useState("");

  useEffect(() => { loadLanguages().then((ls) => { setLanguages(ls); setCurrent((c) => (c.code ? c : { ...c, code: ls.find((l) => l.id === c.language)?.starter ?? "" })); }); }, []);
  useEffect(() => { localStorage.setItem(DRAFT, JSON.stringify(current)); }, [current]);

  const set = (patch: Partial<typeof current>) => setCurrent((c) => ({ ...c, ...patch }));

  async function runCode() {
    setRunning(true); setError(""); setResult(null);
    try {
      const { id } = await post<{ id: string }>("/submissions/run", { language: current.language, code: current.code, customInput: current.stdin });
      setResult(await waitForRun(id));
    } catch (e) { setError(errorMessage(e)); } finally { setRunning(false); }
  }

  async function save() {
    setSaving(true); setError("");
    try {
      const body = { title: current.title || "Untitled", language: current.language, code: current.code, stdin: current.stdin };
      const s = current.id ? await put<Snippet>(`/workspace/snippets/${current.id}`, body) : await post<Snippet>("/workspace/snippets", body);
      set({ id: s.id });
      snippets.reload(true);
    } catch (e) { setError(errorMessage(e)); } finally { setSaving(false); }
  }

  async function open(id: string) {
    const s = await get<Snippet>(`/workspace/snippets/${id}`);
    setCurrent({ id: s.id, title: s.title, language: s.language, code: s.code, stdin: s.stdin });
    setResult(null);
  }

  async function remove(id: string) {
    if (!confirm("Delete this snippet?")) return;
    await del(`/workspace/snippets/${id}`);
    if (current.id === id) set({ id: undefined });
    snippets.reload(true);
  }

  const newFile = () => setCurrent({ title: "Untitled", language: current.language, code: languages.find((l) => l.id === current.language)?.starter ?? "", stdin: "" });
  const test = result?.result?.tests[0];

  return (
    <>
      <PageHeader eyebrow="Playground" title="Workspace" subtitle="Experiment freely: write code in C, C++, Java, JavaScript, TypeScript or Python, run it with your own input in the Docker sandbox, and save snippets for later." />
      <div className="grid gap-4 xl:grid-cols-[240px_minmax(0,1fr)_380px]">
        <aside className="card flex max-h-[70vh] flex-col overflow-hidden">
          <div className="flex items-center justify-between border-b border-line px-4 py-3"><b className="text-sm">My snippets</b><button className="btn-ghost px-2" title="New" onClick={newFile}><FilePlus2 className="h-4 w-4" /></button></div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {snippets.loading ? <div className="p-4"><Spinner /></div> : !snippets.data?.length ? <p className="p-4 text-xs text-muted">Saved snippets appear here.</p> :
              snippets.data.map((s) => (
                <div key={s.id} className={clsx("group flex cursor-pointer items-center gap-2 border-b border-line/50 px-4 py-2.5 hover:bg-panel2", s.id === current.id && "bg-brand/10")} onClick={() => open(s.id)}>
                  <div className="min-w-0 flex-1"><div className="truncate text-sm font-semibold">{s.title}</div><div className="text-[11px] text-muted">{LANG_LABEL[s.language]} · {timeAgo(s.updatedAt)}</div></div>
                  <button className="hidden text-muted hover:text-bad group-hover:block" onClick={(e) => { e.stopPropagation(); remove(s.id); }}><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
              ))}
          </div>
        </aside>

        <section className="card flex h-[70vh] flex-col overflow-hidden">
          <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
            <input className="input h-8 w-48 py-1" value={current.title} onChange={(e) => set({ title: e.target.value })} />
            <div className="relative">
              <select className="h-8 appearance-none rounded-md border border-line bg-panel2 pl-3 pr-8 text-sm font-semibold outline-none" value={current.language}
                onChange={(e) => { const l = e.target.value; const starter = languages.find((x) => x.id === l)?.starter ?? ""; set({ language: l, code: current.code.trim() && !confirm("Switch language and replace the code with the starter template?") ? current.code : starter }); }}>
                {languages.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2 top-2 h-4 w-4 text-muted" />
            </div>
            <div className="ml-auto flex gap-2">
              <button className="btn-secondary" onClick={save} disabled={saving}>{saving ? <Spinner /> : <Save className="h-4 w-4" />} {current.id ? "Save" : "Save as snippet"}</button>
              <button className="btn-primary" onClick={runCode} disabled={running}>{running ? <Spinner /> : <Play className="h-4 w-4" />} Run</button>
            </div>
          </div>
          <div className="min-h-0 flex-1"><CodeEditor language={current.language} value={current.code} onChange={(code) => set({ code })} /></div>
        </section>

        <section className="flex flex-col gap-4">
          <div className="card p-4">
            <div className="label">Standard input</div>
            <textarea className="input min-h-[140px] font-mono text-xs" placeholder="Input passed to your program on stdin" value={current.stdin} onChange={(e) => set({ stdin: e.target.value })} />
          </div>
          <div className="card flex min-h-[260px] flex-1 flex-col p-4">
            <div className="mb-2 flex items-center justify-between"><div className="label mb-0">Output</div>{result?.result && <VerdictBadge verdict={result.result.verdict} />}</div>
            {error && <Notice tone="bad">{error}</Notice>}
            {running && <div className="flex items-center gap-2 text-sm text-muted"><Spinner /> Running in sandbox…</div>}
            {result?.result && (
              <div className="space-y-3 text-xs">
                {result.result.compileOutput ? <pre className="whitespace-pre-wrap rounded-lg border border-line bg-[#0d1018] p-3 font-mono text-bad">{result.result.compileOutput}</pre> : test && (
                  <>
                    <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-lg border border-line bg-[#0d1018] p-3 font-mono text-[#c9cee0]">{test.stdout || <span className="italic text-muted">(no output)</span>}</pre>
                    {test.stderr && <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded-lg border border-bad/30 bg-bad/5 p-3 font-mono text-bad">{test.stderr}</pre>}
                    <div className="text-muted">Exit code {test.exitCode} · {test.timeMs} ms · {(test.memoryKb / 1024).toFixed(1)} MB</div>
                  </>
                )}
              </div>
            )}
            {!running && !result && !error && <p className="text-sm text-muted">Press Run to execute your program.</p>}
          </div>
        </section>
      </div>
    </>
  );
}
