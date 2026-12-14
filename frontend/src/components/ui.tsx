import clsx from "clsx";
import { Loader2 } from "lucide-react";
import { ReactNode } from "react";
import { VERDICT_LABEL, verdictTone } from "../lib/format";
import type { Verdict } from "../lib/types";

export function PageHeader({ eyebrow, title, subtitle, actions }: { eyebrow?: string; title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
      <div>
        {eyebrow && <div className="eyebrow mb-2">{eyebrow}</div>}
        <h1 className="font-display text-3xl font-bold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-1.5 max-w-2xl text-sm text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}

export const Spinner = ({ className }: { className?: string }) => <Loader2 className={clsx("animate-spin", className ?? "h-4 w-4")} />;

export function Loading({ label = "Loading…" }: { label?: string }) {
  return <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted"><Spinner /> {label}</div>;
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="card flex items-center justify-between gap-4 border-bad/30 bg-bad/5 p-4 text-sm text-bad">
      <span>{message}</span>
      {onRetry && <button className="btn-secondary" onClick={onRetry}>Retry</button>}
    </div>
  );
}

export function Empty({ icon: Icon, title, hint, action }: { icon: React.ComponentType<{ className?: string }>; title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
      <div className="mb-1 grid h-12 w-12 place-items-center rounded-xl bg-brand-soft text-brand"><Icon className="h-6 w-6" /></div>
      <b className="text-sm">{title}</b>
      {hint && <span className="max-w-sm text-sm text-muted">{hint}</span>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

const TONES: Record<string, string> = {
  ok: "border-ok/30 bg-ok/10 text-ok",
  bad: "border-bad/30 bg-bad/10 text-bad",
  warn: "border-warn/30 bg-warn/10 text-warn",
  info: "border-info/30 bg-info/10 text-info",
  brand: "border-brand/30 bg-brand/10 text-brand",
  muted: "border-line bg-panel2 text-muted",
};
export function Badge({ tone = "muted", children, className }: { tone?: keyof typeof TONES; children: ReactNode; className?: string }) {
  return <span className={clsx("inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-semibold", TONES[tone], className)}>{children}</span>;
}

export function VerdictBadge({ verdict, className }: { verdict: Verdict; className?: string }) {
  const tone = verdictTone(verdict);
  return (
    <Badge tone={tone as keyof typeof TONES} className={className}>
      {(verdict === "PENDING" || verdict === "RUNNING") && <Spinner className="h-3 w-3" />}
      {VERDICT_LABEL[verdict]}
    </Badge>
  );
}

export function StatCard({ label, value, hint, icon: Icon, tone = "brand" }: { label: string; value: ReactNode; hint?: string; icon: React.ComponentType<{ className?: string }>; tone?: "brand" | "ok" | "warn" | "info" }) {
  const toneCls = { brand: "bg-brand-soft text-brand", ok: "bg-ok/10 text-ok", warn: "bg-warn/10 text-warn", info: "bg-info/10 text-info" }[tone];
  return (
    <div className="card p-5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wider text-muted">{label}</span>
        <span className={clsx("grid h-8 w-8 place-items-center rounded-lg", toneCls)}><Icon className="h-4 w-4" /></span>
      </div>
      <div className="mt-3 font-display text-3xl font-bold">{value}</div>
      {hint && <div className="mt-1 text-xs text-muted">{hint}</div>}
    </div>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: Array<{ id: T; label: ReactNode }>; value: T; onChange: (t: T) => void }) {
  return (
    <div className="flex gap-1 border-b border-line px-2">
      {tabs.map((t) => (
        <button key={t.id} onClick={() => onChange(t.id)}
          className={clsx("relative px-3 py-2.5 text-sm font-semibold transition", value === t.id ? "text-ink" : "text-muted hover:text-ink")}>
          {t.label}
          {value === t.id && <span className="absolute inset-x-2 -bottom-px h-0.5 rounded bg-brand" />}
        </button>
      ))}
    </div>
  );
}

export function Pager({ page, total, limit, onPage }: { page: number; total: number; limit: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / limit));
  if (pages <= 1) return null;
  return (
    <div className="flex items-center justify-end gap-2 px-4 py-3 text-sm text-muted">
      <button className="btn-ghost" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
      <span>Page {page} of {pages}</span>
      <button className="btn-ghost" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</button>
    </div>
  );
}

export function Avatar({ name, size = 32 }: { name: string; size?: number }) {
  const hue = [...name].reduce((h, c) => (h + c.charCodeAt(0) * 7) % 360, 0);
  return (
    <span className="grid shrink-0 place-items-center rounded-full font-bold text-white"
      style={{ width: size, height: size, fontSize: size * 0.38, background: `linear-gradient(140deg, hsl(${hue} 45% 42%), hsl(${(hue + 50) % 360} 50% 55%))` }}>
      {name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join("")}
    </span>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}

export function Notice({ tone = "info", children }: { tone?: "info" | "ok" | "bad" | "warn"; children: ReactNode }) {
  return <div className={clsx("rounded-lg border px-3.5 py-2.5 text-sm", TONES[tone])}>{children}</div>;
}
