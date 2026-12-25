import { AlertTriangle, Lock, ShieldCheck, Smartphone, WifiOff } from "lucide-react";
import { createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { ApiError, errorMessage, get, post } from "../lib/api";
import { secureApp, type AppEvent } from "../lib/secure";
import { getSocket } from "../lib/socket";
import type { ExamView } from "../lib/types";
import { Notice, Spinner } from "../components/ui";
import { useAuth } from "./AuthContext";

interface ExamState {
  /** The exam being sat on this laptop, or null. */
  exam: ExamView | null;
  /** An exam this student is sitting on another device. */
  elsewhere: boolean;
  enter: (contestId: string) => Promise<void>;
  finish: () => Promise<void>;
}
const Ctx = createContext<ExamState>({ exam: null, elsewhere: false, enter: async () => undefined, finish: async () => undefined });
export const useExam = () => useContext(Ctx);

const HEARTBEAT_MS = 5000;

export function ExamProvider({ children }: { children: ReactNode }) {
  const { user, loading, logout } = useAuth();
  const [active, setActive] = useState<(ExamView & { onThisDevice: boolean }) | null>(null);
  const [offline, setOffline] = useState(false);
  const [lockError, setLockError] = useState("");
  const skew = useRef(0);
  const queue = useRef<AppEvent[]>([]);
  const exam = active?.onThisDevice && secureApp ? active : null;
  const examId = exam?.id;
  const student = user?.role === "STUDENT" ? user.id : null;

  // The laptop is locked from the moment a student signs in to the app until they sign out.
  const lock = useCallback(async () => {
    const r = await secureApp!.lock();
    setLockError(r.ok ? "" : r.reason ?? "This laptop could not be locked");
  }, []);
  useEffect(() => {
    if (!secureApp || loading) return;
    if (student) lock(); else { secureApp.unlock(); setLockError(""); }
  }, [student, loading, lock]);

  const setView = useCallback((v: ExamView | null) => setActive(v && v.state !== "ENDED" ? { ...v, onThisDevice: true } : null), []);

  useEffect(() => {
    if (!student) { setActive(null); return; }
    get<(ExamView & { onThisDevice: boolean }) | null>("/proctor/active").then(setActive).catch(() => undefined);
  }, [student]);

  const beat = useCallback(async () => {
    if (!examId) return;
    try {
      // Heartbeats can overlap, so an event is taken out before it is sent and put back if that fails.
      for (let e = queue.current.shift(); e; e = queue.current.shift()) {
        const event = e;
        await post(`/proctor/sessions/${examId}/events`, event).catch((err) => {
          if (!(err instanceof ApiError)) queue.current.unshift(event);
          throw err;
        });
      }
      const ts = Date.now() + skew.current;
      setView(await post<ExamView>(`/proctor/sessions/${examId}/heartbeat`, { ts, signature: await secureApp!.sign(`beat:${examId}:${ts}`) }));
      setOffline(false);
    } catch (e) {
      const server = e instanceof ApiError && e.code === "EXAM_CLOCK" ? (e.details as { serverTime?: number })?.serverTime : undefined;
      if (server) skew.current = server - Date.now();
      else if (e instanceof ApiError && e.code === "EXAM_OTHER_DEVICE") setActive((a) => a && { ...a, onThisDevice: false });
      else if (e instanceof ApiError && e.status === 404) setActive(null);
      else setOffline(true);
    }
  }, [examId, setView]);

  useEffect(() => {
    if (!examId) { setOffline(false); return; }
    beat();
    const timer = setInterval(beat, HEARTBEAT_MS);
    const off = secureApp!.onEvent((e) => { queue.current.push(e); beat(); });
    const socket = getSocket();
    socket.on("exam:update", beat);
    return () => { clearInterval(timer); off(); socket.off("exam:update", beat); };
  }, [examId, beat]);

  const enter = useCallback(async (contestId: string) => {
    if (!secureApp) throw new Error("Open this exam in the CodeCampus Secure app");
    const { nonce } = await post<{ nonce: string }>(`/proctor/contests/${contestId}/challenge`);
    setView(await post<ExamView>(`/proctor/contests/${contestId}/start`, { signature: await secureApp.sign(`start:${nonce}`), computer: secureApp.computer }));
  }, [setView]);

  const finish = useCallback(async () => {
    if (!examId) return;
    await post(`/proctor/sessions/${examId}/finish`);
    setActive(null);
  }, [examId]);

  return (
    <Ctx.Provider value={{ exam, elsewhere: !!active && !exam, enter, finish }}>
      {children}
      {lockError ? (
        <Cover icon={Lock} title="This laptop is not locked">
          <p>{lockError}</p>
          <div className="mt-5 flex justify-center gap-2"><button className="btn-primary" onClick={lock}>Try again</button><button className="btn-secondary" onClick={() => logout()}>Log out</button></div>
        </Cover>
      ) : exam && <ExamCover exam={exam} offline={offline} />}
    </Ctx.Provider>
  );
}

/** Hides the whole page, so the problem cannot be read while the exam is paused. */
function Cover({ icon: Icon, title, children }: { icon: typeof Lock; title: string; children: ReactNode }) {
  return (
    <div role="alertdialog" aria-label={title} className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-bg p-6">
      <div className="card w-full max-w-lg p-8 text-center text-sm text-muted">
        <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-brand-soft text-brand"><Icon className="h-7 w-7" /></div>
        <h1 className="mb-2 font-display text-2xl font-bold text-ink">{title}</h1>
        {children}
      </div>
    </div>
  );
}

function ExamCover({ exam, offline }: { exam: ExamView; offline: boolean }) {
  if (exam.state === "LOCKED") return (
    <Cover icon={Lock} title="Your exam is locked">
      <p>{exam.lockReason}. Raise your hand: only the invigilator can unlock it.</p>
      <p className="mt-2">Your code is saved. This screen opens again by itself after the unlock.</p>
    </Cover>
  );
  if (offline || exam.state === "APP_OFFLINE") return (
    <Cover icon={WifiOff} title="Connection lost"><p className="flex items-center justify-center gap-2"><Spinner /> Reconnecting to the server. Your code is saved.</p></Cover>
  );
  if (exam.state === "WAITING_PHONE") return <Cover icon={Smartphone} title="Link your phone"><PhoneQr exam={exam} /></Cover>;
  if (exam.state === "PHONE_AWAY") return (
    <Cover icon={AlertTriangle} title="Exam paused">
      <p>Your phone left the exam screen. Open it again on your phone to continue.</p>
      <p className="mt-2 font-semibold text-warn">Violations: {exam.violationCount} of {exam.maxViolations}</p>
      <details className="mt-5"><summary className="cursor-pointer">Closed the page on your phone? Link it again</summary><div className="mt-4"><PhoneQr exam={exam} /></div></details>
    </Cover>
  );
  return null;
}

function PhoneQr({ exam }: { exam: ExamView }) {
  const [code, setCode] = useState("");
  const [image, setImage] = useState("");
  const [error, setError] = useState("");
  const local = ["localhost", "127.0.0.1"].includes(location.hostname);

  useEffect(() => {
    let stop = false;
    const load = async () => {
      try {
        const r = await post<{ code: string }>(`/proctor/sessions/${exam.id}/pair-code`);
        const png = await QRCode.toDataURL(`${location.origin}/phone?code=${r.code}`, { width: 260, margin: 2 });
        if (!stop) { setCode(r.code); setImage(png); setError(""); }
      } catch (e) { if (!stop) setError(errorMessage(e)); }
    };
    load();
    const t = setInterval(load, 4 * 60_000); // codes last five minutes
    return () => { stop = true; clearInterval(t); };
  }, [exam.id]);

  return (
    <div>
      <p>Scan this code with your phone's camera and sign in there with <b className="text-ink">the same account</b>. Then keep the phone open, face up, next to the laptop.</p>
      {error && <div className="mt-3"><Notice tone="bad">{error}</Notice></div>}
      {local && <div className="mt-3"><Notice tone="warn">This app is connected to “{location.hostname}”, which a phone cannot reach. Set the server's network address in the app's configuration.</Notice></div>}
      {image ? <img src={image} alt="QR code to link your phone" className="mx-auto mt-5 rounded-xl" width={260} height={260} /> : <div className="grid h-[260px] place-items-center"><Spinner /></div>}
      <p className="mt-4">Or open <b className="text-ink">{location.host}/phone</b> and type</p>
      <div className="mt-1 font-mono text-2xl font-bold tracking-[6px] text-brand" data-testid="pair-code">{code}</div>
    </div>
  );
}

export function ExamBar({ onFinish }: { onFinish: () => void }) {
  const { exam } = useExam();
  if (!exam) return null;
  return (
    <header className="sticky top-0 z-20 flex h-12 items-center gap-4 border-b border-line bg-[#0d1018] px-5 text-xs text-muted">
      <span className="flex items-center gap-1.5 font-semibold text-ok"><ShieldCheck className="h-4 w-4" /> Secure exam</span>
      {exam.requirePhone && <span className="flex items-center gap-1.5"><Smartphone className="h-4 w-4" /> {exam.phoneDevice ?? "No phone"}</span>}
      <span className={exam.violationCount ? "font-semibold text-warn" : ""}>Violations: {exam.violationCount} of {exam.maxViolations}</span>
      <button className="btn-danger ml-auto h-8 px-3 text-xs" onClick={onFinish}>Finish exam</button>
    </header>
  );
}
