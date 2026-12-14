import { ArrowDown, ArrowLeft, ArrowUp, Plus, Trash2 } from "lucide-react";
import { FormEvent, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { errorMessage, get, post, put } from "../../lib/api";
import type { ContestDetail, Paged, ProblemListItem } from "../../lib/types";
import { Badge, Field, Loading, Notice, PageHeader, Spinner } from "../../components/ui";

/** <input type="datetime-local"> works in local time; convert to/from ISO. */
const toLocal = (iso: string) => { const d = new Date(iso); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
const inHours = (h: number) => toLocal(new Date(Date.now() + h * 3_600_000).toISOString());

export default function ContestEditor() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [form, setForm] = useState({ title: "", description: "", rules: "- ICPC scoring: points per accepted problem\n- Penalty: minutes from start + penalty per wrong attempt\n- Compilation errors are not penalised", startTime: inHours(24), endTime: inHours(26), penaltyMinutes: 10 });
  const [problems, setProblems] = useState<Array<{ problemId: string; title: string; points: number }>>([]);
  const [bank, setBank] = useState<ProblemListItem[]>([]);
  const [pick, setPick] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const loads: Promise<unknown>[] = [get<Paged<ProblemListItem>>("/problems?includeDrafts=true&limit=100").then((p) => setBank(p.rows))];
    if (id) loads.push(get<ContestDetail>(`/contests/${id}`).then((c) => {
      setForm({ title: c.title, description: c.description, rules: c.rules, startTime: toLocal(c.startTime), endTime: toLocal(c.endTime), penaltyMinutes: c.penaltyMinutes });
      setProblems(c.problems.map((p) => ({ problemId: p.id, title: p.title, points: p.points })));
    }));
    Promise.all(loads).catch((e) => setError(errorMessage(e))).finally(() => setLoading(false));
  }, [id]);

  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));
  const move = (i: number, d: -1 | 1) => { const n = [...problems]; [n[i], n[i + d]] = [n[i + d], n[i]]; setProblems(n); };
  const available = bank.filter((b) => !problems.some((p) => p.problemId === b.id));

  async function save(e: FormEvent) {
    e.preventDefault(); setSaving(true); setError("");
    const body = { ...form, startTime: new Date(form.startTime).toISOString(), endTime: new Date(form.endTime).toISOString(), problems: problems.map(({ problemId, points }) => ({ problemId, points })) };
    try { if (id) await put(`/contests/${id}`, body); else await post("/contests", body); navigate("/admin/contests"); }
    catch (err) { setError(errorMessage(err)); } finally { setSaving(false); }
  }

  if (loading) return <Loading />;
  return (
    <form onSubmit={save}>
      <Link to="/admin/contests" className="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-ink"><ArrowLeft className="h-4 w-4" /> Contests</Link>
      <PageHeader eyebrow="Faculty" title={id ? "Edit contest" : "New contest"} subtitle="Tip: use draft (unpublished) problems so students cannot see them before the contest."
        actions={<button className="btn-primary" disabled={saving}>{saving && <Spinner />} Save contest</button>} />
      {error && <div className="mb-4"><Notice tone="bad">{error}</Notice></div>}
      <div className="grid gap-4 xl:grid-cols-2">
        <div className="card space-y-4 p-5">
          <Field label="Title"><input className="input" required value={form.title} onChange={(e) => set("title", e.target.value)} /></Field>
          <Field label="Description"><textarea className="input min-h-[80px]" value={form.description} onChange={(e) => set("description", e.target.value)} /></Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Start"><input className="input" type="datetime-local" required value={form.startTime} onChange={(e) => set("startTime", e.target.value)} /></Field>
            <Field label="End"><input className="input" type="datetime-local" required value={form.endTime} onChange={(e) => set("endTime", e.target.value)} /></Field>
          </div>
          <Field label="Penalty per wrong attempt (minutes)"><input className="input" type="number" min={0} max={120} value={form.penaltyMinutes} onChange={(e) => set("penaltyMinutes", Number(e.target.value))} /></Field>
          <Field label="Rules (Markdown)"><textarea className="input min-h-[110px] font-mono text-xs" value={form.rules} onChange={(e) => set("rules", e.target.value)} /></Field>
        </div>
        <div className="card p-5">
          <h3 className="mb-3 font-display font-semibold">Problems</h3>
          <div className="mb-4 flex gap-2">
            <select className="input" value={pick} onChange={(e) => setPick(e.target.value)}>
              <option value="">Choose from the problem bank…</option>
              {available.map((p) => <option key={p.id} value={p.id}>{p.title} {p.isPublished ? "(published)" : "(draft)"}</option>)}
            </select>
            <button type="button" className="btn-secondary" disabled={!pick} onClick={() => { const p = bank.find((b) => b.id === pick)!; setProblems([...problems, { problemId: p.id, title: p.title, points: 100 }]); setPick(""); }}><Plus className="h-4 w-4" /> Add</button>
          </div>
          {!problems.length && <p className="text-sm text-muted">Add at least one problem.</p>}
          <div className="space-y-2">
            {problems.map((p, i) => {
              const meta = bank.find((b) => b.id === p.problemId);
              return (
                <div key={p.problemId} className="flex items-center gap-3 rounded-lg border border-line bg-panel2 px-3 py-2">
                  <span className="font-display text-lg font-bold text-brand">{String.fromCharCode(65 + i)}</span>
                  <div className="min-w-0 flex-1"><div className="truncate text-sm font-semibold">{p.title}</div>{meta?.isPublished && <Badge tone="warn" className="mt-0.5">Already public</Badge>}</div>
                  <input className="input w-24" type="number" min={1} value={p.points} title="Points" onChange={(e) => setProblems(problems.map((x, j) => (j === i ? { ...x, points: Number(e.target.value) } : x)))} />
                  <button type="button" className="text-muted disabled:opacity-30" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp className="h-4 w-4" /></button>
                  <button type="button" className="text-muted disabled:opacity-30" disabled={i === problems.length - 1} onClick={() => move(i, 1)}><ArrowDown className="h-4 w-4" /></button>
                  <button type="button" className="text-muted hover:text-bad" onClick={() => setProblems(problems.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></button>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </form>
  );
}
