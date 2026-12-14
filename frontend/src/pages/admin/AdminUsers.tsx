import { KeyRound, UserPlus, Users, X } from "lucide-react";
import { FormEvent, ReactNode, useState } from "react";
import { errorMessage, get, patch, post } from "../../lib/api";
import { useAuth } from "../../context/AuthContext";
import { dateTime } from "../../lib/format";
import { useAsync } from "../../lib/hooks";
import type { Paged, Role } from "../../lib/types";
import { Badge, Empty, ErrorBox, Field, Loading, Notice, PageHeader, Pager, Spinner, Tabs } from "../../components/ui";

interface UserRow {
  id: string; name: string; email: string; role: Role; isActive: boolean;
  rollNumber: string | null; batch: string | null; createdAt: string;
  _count: { solves: number; submissions: number };
}
type Msg = { tone: "ok" | "bad"; text: string } | null;

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div className="card w-full max-w-md p-6" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-display text-lg font-bold">{title}</h2>
          <button className="text-muted hover:text-ink" onClick={onClose} aria-label="Close"><X className="h-5 w-5" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

function CreateUserModal({ defaultRole, onClose, onCreated }: { defaultRole: Role; onClose: () => void; onCreated: (text: string) => void }) {
  const [form, setForm] = useState({ name: "", email: "", password: "", role: defaultRole, rollNumber: "", batch: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      await post("/users", { ...form, rollNumber: form.rollNumber || undefined, batch: form.batch || undefined });
      onCreated(`${form.role === "ADMIN" ? "Faculty" : "Student"} account created for ${form.email}. Share the password with them; they can change it from their profile.`);
    } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  }

  return (
    <Modal title="Add account" onClose={onClose}>
      <form onSubmit={submit} className="grid gap-4">
        {error && <Notice tone="bad">{error}</Notice>}
        <Field label="Account type">
          <select className="input" value={form.role} onChange={set("role")}>
            <option value="STUDENT">Student</option>
            <option value="ADMIN">Faculty / Admin</option>
          </select>
        </Field>
        <Field label="Full name"><input className="input" required value={form.name} onChange={set("name")} /></Field>
        <Field label="Email"><input className="input" type="email" required value={form.email} onChange={set("email")} /></Field>
        {form.role === "STUDENT" && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Roll number"><input className="input" value={form.rollNumber} onChange={set("rollNumber")} /></Field>
            <Field label="Batch"><input className="input" value={form.batch} onChange={set("batch")} /></Field>
          </div>
        )}
        <Field label="Initial password" hint="At least 8 characters with a letter and a number.">
          <input className="input" type="text" autoComplete="off" required value={form.password} onChange={set("password")} />
        </Field>
        <button className="btn-primary" disabled={busy}>{busy && <Spinner />} Create account</button>
      </form>
    </Modal>
  );
}

function ResetPasswordModal({ user, onClose, onDone }: { user: UserRow; onClose: () => void; onDone: (text: string) => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      await post(`/users/${user.id}/password`, { newPassword: password });
      onDone(`Password for ${user.email} was reset. They were signed out of all devices.`);
    } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  }

  return (
    <Modal title={`Reset password · ${user.name}`} onClose={onClose}>
      <form onSubmit={submit} className="grid gap-4">
        {error && <Notice tone="bad">{error}</Notice>}
        <p className="text-sm text-muted">Set a new password for <span className="text-ink">{user.email}</span> and share it with them. They can change it after signing in.</p>
        <Field label="New password" hint="At least 8 characters with a letter and a number.">
          <input className="input" type="text" autoComplete="off" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <button className="btn-primary" disabled={busy}>{busy && <Spinner />} Reset password</button>
      </form>
    </Modal>
  );
}

export default function AdminUsers() {
  const { user: me } = useAuth();
  const [role, setRoleTab] = useState<Role>("STUDENT");
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [msg, setMsg] = useState<Msg>(null);
  const [creating, setCreating] = useState(false);
  const [resetting, setResetting] = useState<UserRow | null>(null);
  const list = useAsync(() => get<Paged<UserRow>>(`/users?page=${page}&limit=25&role=${role}&q=${encodeURIComponent(q)}`), [page, q, role]);

  const run = async (fn: () => Promise<unknown>, text: string) => {
    try { await fn(); setMsg({ tone: "ok", text }); list.reload(true); }
    catch (e) { setMsg({ tone: "bad", text: errorMessage(e) }); }
  };

  function changeRole(u: UserRow, next: Role) {
    if (!confirm(`Change ${u.name} to ${next === "ADMIN" ? "Faculty (admin)" : "Student"}? They will be signed out and must use the ${next === "ADMIN" ? "Faculty" : "Student"} login.`)) return;
    run(() => patch(`/users/${u.id}/role`, { role: next }), `${u.name} is now ${next === "ADMIN" ? "faculty" : "a student"}.`);
  }
  function toggleActive(u: UserRow) {
    if (u.isActive && !confirm(`Disable ${u.name}? They will be signed out and cannot log in until re-enabled.`)) return;
    run(() => patch(`/users/${u.id}`, { isActive: !u.isActive }), `${u.name} was ${u.isActive ? "disabled" : "enabled"}.`);
  }

  return (
    <>
      <PageHeader eyebrow="Faculty" title="Users"
        subtitle="Create student and faculty accounts, reset passwords, and disable accounts. Students can also sign up themselves."
        actions={<button className="btn-primary" onClick={() => setCreating(true)}><UserPlus className="h-4 w-4" /> Add account</button>} />
      {msg && <div className="mb-4"><Notice tone={msg.tone}>{msg.text}</Notice></div>}

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Tabs tabs={[{ id: "STUDENT" as Role, label: "Students" }, { id: "ADMIN" as Role, label: "Faculty / Admins" }]} value={role}
          onChange={(r) => { setRoleTab(r); setPage(1); }} />
        <input className="input max-w-sm" placeholder="Search name, email or roll number…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
      </div>

      <div className="card overflow-hidden">
        {list.loading ? <Loading /> : list.error ? <div className="p-4"><ErrorBox message={list.error} /></div> : !list.data?.rows.length ? <Empty icon={Users} title="No users found" /> : (
          <>
            <table className="w-full">
              <thead><tr className="border-b border-line">
                <th className="table-head">User</th>
                {role === "STUDENT" && <th className="table-head hidden md:table-cell">Roll no. / Batch</th>}
                <th className="table-head">Status</th>
                {role === "STUDENT" && <th className="table-head hidden lg:table-cell">Solved</th>}
                <th className="table-head hidden lg:table-cell">Joined</th>
                <th className="table-head text-right">Actions</th>
              </tr></thead>
              <tbody>{list.data.rows.map((u) => (
                <tr key={u.id} className="border-b border-line/60 last:border-0">
                  <td className="table-cell"><div className="font-semibold">{u.name} {u.id === me?.id && <Badge tone="brand">You</Badge>}</div><div className="text-xs text-muted">{u.email}</div></td>
                  {role === "STUDENT" && <td className="table-cell hidden text-muted md:table-cell">{u.rollNumber ?? "—"}<div className="text-xs">{u.batch ?? ""}</div></td>}
                  <td className="table-cell">{u.isActive ? <Badge tone="ok">Active</Badge> : <Badge tone="bad">Disabled</Badge>}</td>
                  {role === "STUDENT" && <td className="table-cell hidden text-muted lg:table-cell">{u._count.solves} / {u._count.submissions} subs</td>}
                  <td className="table-cell hidden text-xs text-muted lg:table-cell">{dateTime(u.createdAt)}</td>
                  <td className="table-cell">
                    <div className="flex flex-wrap justify-end gap-1">
                      <button className="btn-ghost text-xs" onClick={() => setResetting(u)}><KeyRound className="h-3.5 w-3.5" /> Reset password</button>
                      {u.id !== me?.id && <>
                        <button className="btn-ghost text-xs" onClick={() => toggleActive(u)}>{u.isActive ? "Disable" : "Enable"}</button>
                        <button className="btn-ghost text-xs" onClick={() => changeRole(u, u.role === "ADMIN" ? "STUDENT" : "ADMIN")}>{u.role === "ADMIN" ? "Make student" : "Make faculty"}</button>
                      </>}
                    </div>
                  </td>
                </tr>
              ))}</tbody>
            </table>
            <Pager page={page} total={list.data.total} limit={25} onPage={setPage} />
          </>
        )}
      </div>

      {creating && <CreateUserModal defaultRole={role} onClose={() => setCreating(false)}
        onCreated={(text) => { setCreating(false); setMsg({ tone: "ok", text }); list.reload(true); }} />}
      {resetting && <ResetPasswordModal user={resetting} onClose={() => setResetting(null)}
        onDone={(text) => { setResetting(null); setMsg({ tone: "ok", text }); }} />}
    </>
  );
}
