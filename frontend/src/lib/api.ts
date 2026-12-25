/**
 * API client.
 * - Cookies carry the session (httpOnly; JavaScript never sees tokens).
 * - On a 401 the client calls POST /auth/refresh once and retries the request.
 *   Concurrent 401s share ONE refresh call (single-flight), which avoids the token-rotation
 *   race that logged users out when several requests expired at the same time.
 * - If refresh fails, listeners are told the session is over (AuthContext logs out).
 */
export class ApiError extends Error {
  constructor(message: string, public status: number, public code?: string, public details?: unknown) {
    super(message);
  }
}

type Envelope<T> = { Success: boolean; Message: string; Data: T; Errors: { code?: string; details?: unknown } | null };

const BASE = "/api/v1";
let refreshing: Promise<boolean | null> | null = null;
const sessionEndedListeners = new Set<() => void>();
export const onSessionEnded = (fn: () => void) => { sessionEndedListeners.add(fn); return () => { sessionEndedListeners.delete(fn); }; };

/** true: refreshed. false: the session is over. null: no answer, so nothing is known (network down). */
export function refreshSession(): Promise<boolean | null> {
  if (!refreshing) {
    refreshing = fetch(`${BASE}/auth/refresh`, { method: "POST", credentials: "include" })
      .then((r) => (r.ok ? true : r.status < 500 ? false : null))
      .catch(() => null)
      .finally(() => setTimeout(() => { refreshing = null; }, 0));
  }
  return refreshing;
}

const NO_REFRESH = ["/auth/student/login", "/auth/admin/login", "/auth/refresh", "/auth/signup", "/auth/logout", "/auth/forgot-password", "/auth/reset-password", "/auth/config"];

export async function api<T = unknown>(path: string, init: RequestInit & { json?: unknown } = {}, retried = false): Promise<T> {
  const { json, ...rest } = init;
  const res = await fetch(`${BASE}${path}`, {
    ...rest,
    credentials: "include",
    headers: { ...(json !== undefined ? { "Content-Type": "application/json" } : {}), ...(rest.headers || {}) },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });

  if (res.status === 401 && !retried && !NO_REFRESH.some((p) => path.startsWith(p))) {
    const refreshed = await refreshSession();
    if (refreshed) return api<T>(path, init, true);
    // Losing the network must not sign anyone out: in the desktop app that would unlock the laptop.
    if (refreshed === null) throw new Error("The server cannot be reached. Check your connection.");
    sessionEndedListeners.forEach((fn) => fn());
  }

  const body = (await res.json().catch(() => null)) as Envelope<T> | null;
  if (!res.ok || !body?.Success) {
    throw new ApiError(body?.Message || `Request failed (${res.status})`, res.status, body?.Errors?.code, body?.Errors?.details);
  }
  return body.Data;
}

export const get = <T,>(p: string) => api<T>(p);
export const post = <T,>(p: string, json?: unknown) => api<T>(p, { method: "POST", json: json ?? {} });
export const put = <T,>(p: string, json?: unknown) => api<T>(p, { method: "PUT", json: json ?? {} });
export const patch = <T,>(p: string, json?: unknown) => api<T>(p, { method: "PATCH", json: json ?? {} });
export const del = <T,>(p: string) => api<T>(p, { method: "DELETE" });

export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

/** Downloads a file from the API, refreshing the session first if it has run out. */
export async function download(path: string, fallbackName: string) {
  await get("/auth/me");
  const res = await fetch(`${BASE}${path}`, { credentials: "include" });
  if (!res.ok) throw new ApiError((await res.json().catch(() => null))?.Message ?? `Download failed (${res.status})`, res.status);
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? fallbackName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
