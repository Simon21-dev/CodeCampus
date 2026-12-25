import { AlertTriangle, CheckCircle2, Lock, Smartphone } from "lucide-react";
import NoSleep from "nosleep.js";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import clsx from "clsx";
import { ApiError, errorMessage, get, post } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import { duration } from "../lib/format";
import { useNow } from "../lib/hooks";
import type { ExamView } from "../lib/types";
import { Field, Loading, Notice, Spinner } from "../components/ui";

type PhoneExam = ExamView & { title: string };

/** The phone's side of a secure exam: sign in, link, then stay on this screen until the end. */
export default function PhonePage() {
  const { user, loading, login, logout } = useAuth();
  const [params] = useSearchParams();
  const [code, setCode] = useState((params.get("code") ?? "").toUpperCase());
  const [form, setForm] = useState({ email: "", password: "" });
  const [exam, setExam] = useState<PhoneExam | null>(null);
  const [checked, setChecked] = useState(false);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [offline, setOffline] = useState(false);
  const [left, setLeft] = useState(false);
  const noSleep = useRef<NoSleep | null>(null);
  const now = useNow(1000);
  const linked = !!exam;

  // Must be called from a tap: phones only allow full screen and "keep awake" then.
  const holdScreen = () => {
    noSleep.current ??= new NoSleep();
    noSleep.current.enable().catch(() => undefined);
    document.documentElement.requestFullscreen?.().catch(() => undefined);
  };
  useEffect(() => () => noSleep.current?.disable(), []);

  // After a reload, pick the running exam up again.
  useEffect(() => {
    if (!user) { setChecked(!loading); return; }
    get<PhoneExam | null>("/proctor/phone/session").then(setExam).catch(() => undefined).finally(() => setChecked(true));
  }, [user, loading]);

  const report = useCallback(async () => {
    if (document.visibilityState !== "visible") return;
    try {
      const v = await post<PhoneExam | null>("/proctor/phone/status", { visible: true });
      setOffline(false);
      if (!v || v.state === "ENDED") { setExam(null); setDone(true); noSleep.current?.disable(); if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined); }
      else setExam(v);
    } catch (e) { if (!(e instanceof ApiError)) setOffline(true); }
  }, []);

  useEffect(() => {
    if (!linked) return;
    // sendBeacon still goes out while the page is being hidden or closed.
    const away = (detail: string) => {
      setLeft(true);
      navigator.sendBeacon("/api/v1/proctor/phone/status", new Blob([JSON.stringify({ visible: false, detail })], { type: "application/json" }));
    };
    const onVisibility = () => (document.visibilityState === "hidden" ? away("screen off or another app opened") : report());
    const onHide = () => away("page closed");
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onHide);
    report();
    const t = setInterval(report, 5000);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", onVisibility); window.removeEventListener("pagehide", onHide); };
  }, [linked, report]);

  async function link(e: FormEvent) {
    e.preventDefault();
    holdScreen();
    setBusy(true); setError(""); setDone(false);
    try {
      if (!user) await login(form.email, form.password, "student");
      setExam(await post<PhoneExam>("/proctor/phone/link", { code }));
      setLeft(false);
    } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  }

  if (loading || !checked) return <Loading />;

  if (exam) {
    const paused = exam.state === "LOCKED" || offline;
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-5 p-6 text-center" onClick={holdScreen}>
        <div className={clsx("grid h-24 w-24 place-items-center rounded-full", paused ? "bg-bad/10 text-bad" : "bg-ok/10 text-ok")}>
          {paused ? <Lock className="h-12 w-12" /> : <CheckCircle2 className="h-12 w-12" />}
        </div>
        <div>
          <h1 className="font-display text-2xl font-bold">{offline ? "No connection" : exam.state === "LOCKED" ? "Exam locked" : "Phone linked"}</h1>
          <p className="mt-1 text-sm text-muted">{exam.title}</p>
        </div>
        <div className="font-mono text-4xl font-bold text-brand">{duration(Math.max(0, new Date(exam.endTime).getTime() - now))}</div>
        <p className="max-w-xs text-sm">
          {offline ? "Check the Wi-Fi or mobile data on this phone. The exam on your laptop is paused."
            : exam.state === "LOCKED" ? "Ask the invigilator to unlock your exam."
            : "Leave this screen open and the phone on the desk until the exam ends."}
        </p>
        {left && !offline && <Notice tone="warn"><AlertTriangle className="mr-1 inline h-4 w-4" /> You left this screen. It was recorded and your invigilator can see it.</Notice>}
        <p className="text-xs text-muted">Opening another app, locking the phone or closing this page pauses your exam. Violations: {exam.violationCount} of {exam.maxViolations}</p>
      </div>
    );
  }

  return (
    <div className="flex min-h-[100dvh] items-center justify-center p-6">
      <form onSubmit={link} className="card w-full max-w-sm space-y-4 p-6">
        <div className="text-center">
          <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-xl bg-brand-soft text-brand"><Smartphone className="h-6 w-6" /></div>
          <h1 className="font-display text-xl font-bold">Link this phone</h1>
          <p className="mt-1 text-sm text-muted">Use the same account as on your laptop.</p>
        </div>
        {done && <Notice tone="ok">The exam is over. You can use your phone again.</Notice>}
        {error && <Notice tone="bad">{error}</Notice>}
        {user ? (
          <p className="text-center text-sm">Signed in as <b>{user.name}</b>. <button type="button" className="text-brand underline" onClick={() => logout()}>Not you?</button></p>
        ) : (
          <>
            <Field label="Email"><input className="input" type="email" autoComplete="username" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
            <Field label="Password"><input className="input" type="password" autoComplete="current-password" required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></Field>
          </>
        )}
        <Field label="Code shown on the laptop"><input className="input text-center font-mono text-lg uppercase tracking-[4px]" required maxLength={8} autoCapitalize="characters" autoComplete="off" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} /></Field>
        <button className="btn-primary w-full" disabled={busy}>{busy && <Spinner />} Link phone and start</button>
        <p className="text-center text-xs text-muted">First turn on Do Not Disturb. After linking, this screen must stay open until the exam ends.</p>
      </form>
    </div>
  );
}
