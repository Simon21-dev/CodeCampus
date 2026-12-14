import { FormEvent, ReactNode, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { GraduationCap, ShieldCheck } from "lucide-react";
import clsx from "clsx";
import { errorMessage } from "../lib/api";
import { useAuth, type Portal } from "../context/AuthContext";
import { Field, Notice, Spinner } from "../components/ui";

function AuthShell({ portal, title, subtitle, children, footer }: { portal: Portal; title: string; subtitle: string; children: ReactNode; footer?: ReactNode }) {
  const faculty = portal === "admin";
  return (
    <div className="grid min-h-full lg:grid-cols-2">
      <div className="relative hidden flex-col justify-between overflow-hidden border-r border-line bg-[#0d1018] p-12 lg:flex">
        <div className="flex items-center gap-2.5">
          <div className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-brand to-[#6545d7] font-mono font-bold text-white">&gt;_</div>
          <span className="font-display text-xl font-bold">Code<span className="text-[#a68fff]">Campus</span></span>
        </div>
        <div>
          <div className="eyebrow mb-4">{faculty ? "Faculty portal" : "Student portal"}</div>
          <h2 className="font-display text-4xl font-bold leading-tight">
            {faculty ? <>Create problems.<br />Run assessments.<br />Track every student.</> : <>From problem creation<br />to performance insight.</>}
          </h2>
          <p className="mt-4 max-w-md text-muted">
            {faculty
              ? "Manage the problem bank with visible and hidden test cases, schedule contests, review submissions and follow class analytics."
              : "Solve problems in C, C++, Java, JavaScript, TypeScript or Python. Every submission runs in an isolated Docker sandbox against visible and hidden test cases."}
          </p>
          <div className="mt-8 grid max-w-md grid-cols-3 gap-3 text-center text-xs text-muted">
            {["Faculty creates", "Student solves", "Judge evaluates"].map((s, i) => (
              <div key={s} className="card p-3"><div className="font-display text-lg font-bold text-brand">0{i + 1}</div>{s}</div>
            ))}
          </div>
        </div>
        <div className="text-xs text-[#5a6380]">Department of Computer Science &amp; Engineering · Jorhat Engineering College</div>
        <div className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-brand/10 blur-3xl" />
      </div>
      <div className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm">
          <PortalSwitch active={portal} />
          <h1 className="font-display text-2xl font-bold">{title}</h1>
          <p className="mb-6 mt-1 text-sm text-muted">{subtitle}</p>
          {children}
          {footer && <div className="mt-6 text-center text-sm text-muted">{footer}</div>}
        </div>
      </div>
    </div>
  );
}

/** Role-based entry: two separate login portals, as in the system workflow. */
function PortalSwitch({ active }: { active: Portal }) {
  const tab = (portal: Portal, to: string, Icon: typeof GraduationCap, label: string) => (
    <Link to={to} replace className={clsx(
      "flex flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition",
      active === portal ? "bg-brand text-white shadow" : "text-muted hover:text-ink",
    )}>
      <Icon className="h-4 w-4" /> {label}
    </Link>
  );
  return (
    <div className="mb-8 flex gap-1 rounded-xl border border-line bg-panel p-1" role="tablist" aria-label="Choose login portal">
      {tab("student", "/login", GraduationCap, "Student")}
      {tab("admin", "/admin/login", ShieldCheck, "Faculty / Admin")}
    </div>
  );
}

function LoginForm({ portal }: { portal: Portal }) {
  const { login } = useAuth();
  const navigate = useNavigate();
  const loc = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      await login(email, password, portal);
      const from = (loc.state as { from?: string } | null)?.from;
      const home = portal === "admin" ? "/admin" : "/";
      // Only return to a page that belongs to this portal.
      const back = from && (portal === "admin" ? from.startsWith("/admin") : !from.startsWith("/admin")) ? from : home;
      navigate(back, { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally { setBusy(false); }
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      {error && <Notice tone="bad">{error}</Notice>}
      <Field label={portal === "admin" ? "Faculty email" : "Email"}>
        <input className="input" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </Field>
      <Field label="Password">
        <input className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      <button className="btn-primary" disabled={busy}>{busy && <Spinner />} {portal === "admin" ? "Sign in to Faculty portal" : "Sign in"}</button>
      <p className="text-center text-xs text-muted">
        Forgot your password? {portal === "admin" ? "Ask another administrator" : "Ask your faculty"} to reset it from the Users page.
      </p>
    </form>
  );
}

export function LoginPage() {
  return (
    <AuthShell portal="student" title="Student sign in" subtitle="Practice problems, join contests and track your progress."
      footer={<>New student? <Link to="/signup" className="font-semibold text-brand">Create an account</Link></>}>
      <LoginForm portal="student" />
    </AuthShell>
  );
}

export function AdminLoginPage() {
  return (
    <AuthShell portal="admin" title="Faculty sign in" subtitle="For faculty and administrators only."
      footer={<>Faculty accounts are created by an existing administrator.</>}>
      <LoginForm portal="admin" />
    </AuthShell>
  );
}

export function SignupPage() {
  const { signup } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: "", email: "", password: "", confirm: "", rollNumber: "", batch: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (form.password !== form.confirm) { setError("Passwords do not match"); return; }
    setBusy(true); setError("");
    try {
      await signup({ name: form.name, email: form.email, password: form.password, rollNumber: form.rollNumber || undefined, batch: form.batch || undefined });
      navigate("/", { replace: true });
    } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  }

  return (
    <AuthShell portal="student" title="Create a student account" subtitle="Faculty accounts are created by an administrator."
      footer={<>Already registered? <Link to="/login" className="font-semibold text-brand">Sign in</Link></>}>
      <form onSubmit={submit} className="grid gap-4">
        {error && <Notice tone="bad">{error}</Notice>}
        <Field label="Full name"><input className="input" required autoComplete="name" value={form.name} onChange={set("name")} /></Field>
        <Field label="Email"><input className="input" type="email" required autoComplete="email" value={form.email} onChange={set("email")} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Roll number"><input className="input" placeholder="CSE/22/001" value={form.rollNumber} onChange={set("rollNumber")} /></Field>
          <Field label="Batch"><input className="input" placeholder="CSE-2022" value={form.batch} onChange={set("batch")} /></Field>
        </div>
        <Field label="Password" hint="At least 8 characters with a letter and a number.">
          <input className="input" type="password" autoComplete="new-password" required value={form.password} onChange={set("password")} />
        </Field>
        <Field label="Confirm password">
          <input className="input" type="password" autoComplete="new-password" required value={form.confirm} onChange={set("confirm")} />
        </Field>
        <button className="btn-primary" disabled={busy}>{busy && <Spinner />} Create account</button>
      </form>
    </AuthShell>
  );
}
