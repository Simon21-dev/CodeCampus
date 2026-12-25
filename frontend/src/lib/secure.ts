/** Bridge to the CodeCampus Secure desktop app (desktop/preload.js). Undefined in a normal browser. */
export type AppEvent = { type: "FOCUS_LOST" | "FORBIDDEN_APP" | "EXTRA_DISPLAY" | "EMERGENCY_EXIT" | "KEY_BLOCKED"; detail?: string };
export interface SecureApp {
  version: string;
  computer: string;
  /** Programs that must be closed, and the number of screens, before the laptop can be locked. */
  check(): Promise<{ apps: string[]; displays: number }>;
  /** Force-closes those programs. */
  closeApps(): Promise<void>;
  lock(): Promise<{ ok: boolean; reason?: string }>;
  unlock(): Promise<void>;
  /** HMAC of "start:<nonce>" or "beat:<session>:<time>". Refused while the laptop is not locked. */
  sign(message: string): Promise<string>;
  onEvent(fn: (e: AppEvent) => void): () => void;
  quit(): void;
}
declare global { interface Window { codecampusSecure?: SecureApp } }
export const secureApp = window.codecampusSecure;
