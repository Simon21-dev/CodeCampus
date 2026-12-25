/** Message contract shared with the API (backend/src/modules/judge/judge.types.ts). */
export type JobKind = "SUBMISSION" | "RUN";

export interface JudgeJob {
  jobId: string;
  kind: JobKind;
  language: string;
  code: string;
  timeLimitMs: number;
  memoryLimitMb: number;
  tests: Array<{ id: string; input: string; expectedOutput: string | null }>;
  checker?: Checker; // default: EXACT
}

/** How outputs are compared. CUSTOM runs a faculty program that prints OK or WRONG. */
export type Checker =
  | { type: "EXACT" | "MULTIPLE" }
  | { type: "DECIMAL"; tolerance: number }
  | { type: "CUSTOM"; language: string; code: string };

export type TestVerdict =
  | "ACCEPTED" | "WRONG_ANSWER" | "RUNTIME_ERROR" | "TIME_LIMIT_EXCEEDED"
  | "MEMORY_LIMIT_EXCEEDED" | "EXECUTED" | "SKIPPED";

export type FinalVerdict =
  | "ACCEPTED" | "WRONG_ANSWER" | "COMPILATION_ERROR" | "RUNTIME_ERROR" | "TIME_LIMIT_EXCEEDED"
  | "MEMORY_LIMIT_EXCEEDED" | "INTERNAL_ERROR" | "EXECUTED";

export interface TestResult {
  id: string; verdict: TestVerdict; timeMs: number; memoryKb: number;
  stdout: string; stderr: string; exitCode: number;
}

export interface JudgeResult {
  jobId: string;
  kind: JobKind;
  verdict: FinalVerdict;
  compileOutput: string | null;
  error?: string;
  runtimeMs: number;
  memoryKb: number;
  passedCount: number;
  totalCount: number;
  tests: TestResult[];
}
