import { LogOut, Monitor, Smartphone } from "lucide-react";
import { FormEvent, useState } from "react";
import { useNavigate } from "react-router-dom";
import { del, errorMessage, get, patch, post, put } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import { dateTime, timeAgo } from "../lib/format";
import { useAsync } from "../lib/hooks";
import type { User } from "../lib/types";
import { Badge, Field, Notice, PageHeader, Spinner } from "../components/ui";

interface SessionRow { id: string; userAgent: string | null; ip: string | null; createdAt: string; lastUsedAt: string; expiresAt: string; current: boolean }

function device(ua: string | null) {
  if (!ua) return "Unknown device";
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : ua.split(" ")[0];
  const os = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Mac OS/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
  return `${browser}${os ? ` on ${os}` : ""}`;
}

export default function Profile() {
  const { user, setUser, logout } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: user?.name ?? "", rollNumber: user?.rollNumber ?? "", batch: user?.batch ?? "" });
  const [pw, setPw] = useState({ currentPassword: "", newPassword: "" });
  const [msg, setMsg] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const [busy, setBusy] = useState("");
  const sessions = useAsync(() => get<SessionRow[]>("/auth/sessions"), []);

  const act = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(key); setMsg(null);
    try { await fn(); setMsg({ tone: "ok", text: ok }); } catch (e) { setMsg({ tone: "bad", text: errorMessage(e) }); } finally { setBusy(""); }
  };

  return (
    <>
      <PageHeader eyebrow="Account" title="Profile & security" subtitle="Manage your details, password and the devices signed in to your account." />
      {msg && <div className="mb-4"><Notice tone={msg.tone}>{msg.text}</Notice></div>}
      <div className="grid gap-4 lg:grid-cols-2">
        <form className="card space-y-4 p-5" onSubmit={(e: FormEvent) => { e.preventDefault(); act("profile", async () => setUser(await patch<User>("/auth/me", { name: form.name, rollNumber: form.rollNumber || null, batch: form.batch || null })), "Profile updated"); }}>
          <h3 className="font-display font-semibold">Profile</h3>
          <Field label="Email"><input className="input opacity-60" value={user?.email ?? ""} disabled /></Field>
          <Field label="Name"><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Roll number"><input className="input" value={form.rollNumber} onChange={(e) => setForm({ ...form, rollNumber: e.target.value })} /></Field>
            <Field label="Batch" hint={user?.role === "STUDENT" && user.batch ? "Ask your faculty to change it." : undefined}><input className="input disabled:opacity-60" disabled={user?.role === "STUDENT" && !!user.batch} value={form.batch} onChange={(e) => setForm({ ...form, batch: e.target.value })} /></Field>
          </div>
          <button className="btn-primary" disabled={busy === "profile"}>{busy === "profile" && <Spinner />} Save profile</button>
        </form>

        <form className="card space-y-4 p-5" onSubmit={(e: FormEvent) => { e.preventDefault(); act("pw", async () => { await put("/auth/change-password", pw); setPw({ currentPassword: "", newPassword: "" }); sessions.reload(true); }, "Password changed. Other devices were signed out."); }}>
          <h3 className="font-display font-semibold">Change password</h3>
          <Field label="Current password"><input className="input" type="password" value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} /></Field>
          <Field label="New password" hint="At least 8 characters with a letter and a number."><input className="input" type="password" value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} /></Field>
          <button className="btn-primary" disabled={busy === "pw"}>{busy === "pw" && <Spinner />} Update password</button>
        </form>
      </div>

      <div className="card mt-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
          <div><h3 className="font-display font-semibold">Active sessions</h3><p className="text-xs text-muted">Each sign-in is a server-side session. Revoking one signs that device out immediately.</p></div>
          <button className="btn-danger" onClick={() => act("all", async () => { const to = user?.role === "ADMIN" ? "/admin/login" : "/login"; await post("/auth/logout-all"); await logout(); navigate(to); }, "Signed out everywhere")}><LogOut className="h-4 w-4" /> Sign out everywhere</button>
        </div>
        {sessions.data?.map((s) => (
          <div key={s.id} className="flex items-center gap-4 border-b border-line/60 px-5 py-3 last:border-0">
            {/Android|iPhone|iPad/.test(s.userAgent ?? "") ? <Smartphone className="h-5 w-5 text-muted" /> : <Monitor className="h-5 w-5 text-muted" />}
            <div className="flex-1">
              <div className="text-sm font-semibold">{device(s.userAgent)} {s.current && <Badge tone="ok" className="ml-1">This device</Badge>}</div>
              <div className="text-xs text-muted">{s.ip ?? "unknown IP"} · signed in {timeAgo(s.createdAt)} · expires {dateTime(s.expiresAt)}</div>
            </div>
            {!s.current && <button className="btn-ghost text-bad" onClick={() => act("rev", async () => { await del(`/auth/sessions/${s.id}`); sessions.reload(true); }, "Session revoked")}>Revoke</button>}
          </div>
        ))}
      </div>
    </>
  );
}
