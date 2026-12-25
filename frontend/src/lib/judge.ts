import { ApiError, get } from "./api";
import { getSocket } from "./socket";
import type { RunResult, Submission } from "./types";

/**
 * Wait for a judge result: listen for the realtime event and poll as a fallback
 * (in case the socket is reconnecting). Resolves with the final record.
 */
function waitFor<T>(fetcher: () => Promise<T>, done: (t: T) => boolean, event: string, id: string, onProgress?: (t: T) => void, timeoutMs = 120_000): Promise<T> {
  return new Promise((resolve, reject) => {
    const socket = getSocket();
    let finished = false;
    let timer: ReturnType<typeof setTimeout>;
    const started = Date.now();

    const check = async () => {
      if (finished) return;
      try {
        const t = await fetcher();
        if (done(t)) { finish(); resolve(t); return; }
        onProgress?.(t);
      } catch (e) { if (e instanceof ApiError) { finish(); reject(e); return; } } // network trouble: keep asking
      if (Date.now() - started > timeoutMs) { finish(); reject(new Error("The judge is taking too long. Check your submissions later.")); return; }
      timer = setTimeout(check, 1500);
    };
    const onEvent = (p: { id: string }) => { if (p.id === id) { clearTimeout(timer); check(); } };
    const finish = () => { finished = true; clearTimeout(timer); socket.off(event, onEvent); };
    socket.on(event, onEvent);
    timer = setTimeout(check, 700);
  });
}

export const waitForRun = (id: string) =>
  waitFor(() => get<RunResult>(`/submissions/runs/${id}`), (r) => r.status === "DONE", "run:update", id);

export const waitForSubmission = (id: string, onProgress?: (s: Submission) => void) =>
  waitFor(() => get<Submission>(`/submissions/${id}`), (s) => s.verdict !== "PENDING" && s.verdict !== "RUNNING", "submission:update", id, onProgress);
