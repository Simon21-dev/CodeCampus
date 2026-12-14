import type { Verdict } from "./types";

export const VERDICT_LABEL: Record<Verdict, string> = {
  PENDING: "Queued", RUNNING: "Running", ACCEPTED: "Accepted", WRONG_ANSWER: "Wrong Answer",
  COMPILATION_ERROR: "Compilation Error", RUNTIME_ERROR: "Runtime Error", TIME_LIMIT_EXCEEDED: "Time Limit Exceeded",
  MEMORY_LIMIT_EXCEEDED: "Memory Limit Exceeded", INTERNAL_ERROR: "Internal Error", EXECUTED: "Executed", SKIPPED: "Skipped",
};
export const VERDICT_SHORT: Record<Verdict, string> = {
  PENDING: "…", RUNNING: "…", ACCEPTED: "AC", WRONG_ANSWER: "WA", COMPILATION_ERROR: "CE", RUNTIME_ERROR: "RE",
  TIME_LIMIT_EXCEEDED: "TLE", MEMORY_LIMIT_EXCEEDED: "MLE", INTERNAL_ERROR: "IE", EXECUTED: "OK", SKIPPED: "—",
};
export const verdictTone = (v: Verdict) =>
  v === "ACCEPTED" || v === "EXECUTED" ? "ok" : v === "PENDING" || v === "RUNNING" ? "info" : v === "SKIPPED" ? "muted" : v === "COMPILATION_ERROR" || v === "TIME_LIMIT_EXCEEDED" || v === "MEMORY_LIMIT_EXCEEDED" ? "warn" : "bad";

export const LANG_LABEL: Record<string, string> = {
  c: "C", cpp: "C++", java: "Java", javascript: "JavaScript", typescript: "TypeScript", python: "Python",
};

export function timeAgo(iso: string) {
  const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}d ago`;
  return new Date(iso).toLocaleDateString();
}
export const dateTime = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

export function duration(ms: number) {
  if (ms <= 0) return "0s";
  const d = Math.floor(ms / 86_400_000), h = Math.floor((ms % 86_400_000) / 3_600_000),
    m = Math.floor((ms % 3_600_000) / 60_000), s = Math.floor((ms % 60_000) / 1000);
  if (d) return `${d}d ${h}h ${m}m`;
  if (h) return `${h}h ${m}m ${s}s`;
  return `${m}m ${s}s`;
}
export const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join("") || "?";
