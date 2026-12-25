export type Role = "STUDENT" | "ADMIN";
export interface User {
  id: string; email: string; name: string; role: Role; isActive: boolean;
  avatarUrl: string | null; rollNumber: string | null; batch: string | null; createdAt: string;
}
export type Verdict =
  | "PENDING" | "RUNNING" | "ACCEPTED" | "WRONG_ANSWER" | "COMPILATION_ERROR" | "RUNTIME_ERROR"
  | "TIME_LIMIT_EXCEEDED" | "MEMORY_LIMIT_EXCEEDED" | "INTERNAL_ERROR" | "EXECUTED" | "SKIPPED";

export interface Language { id: string; label: string; monaco: string; starter: string }

export interface ProblemListItem {
  id: string; slug: string; title: string; topic: string; tags: string[]; isPublished: boolean;
  submissions: number; acceptanceRate: number | null; solved: boolean; createdAt: string;
}
export type CheckerType = "EXACT" | "DECIMAL" | "MULTIPLE" | "CUSTOM";
export interface Sample { id: string; input: string; expectedOutput: string; explanation: string | null }
export interface Problem {
  id: string; slug: string; title: string; statement: string; inputFormat: string; outputFormat: string;
  constraints: string; topic: string; tags: string[]; timeLimitMs: number; memoryLimitMb: number;
  languages: string[]; starterCode: Record<string, string> | null; isPublished: boolean;
  samples: Sample[]; hiddenCount: number; totalTestCount: number;
  stats: { submissions: number; accepted: number; acceptanceRate: number };
  checkerType: CheckerType; checkerTolerance: number;
  solved: boolean; activeContest: { id: string; title: string; endTime: string } | null;
}
export interface TestCaseInput { id?: string; input: string; expectedOutput: string; isHidden: boolean; explanation?: string | null }
export interface ProblemFull extends Omit<Problem, "samples" | "hiddenCount" | "totalTestCount" | "stats" | "solved" | "activeContest"> {
  testCases: TestCaseInput[]; checkerLanguage: string | null; checkerCode: string | null;
}

export interface TestResultView {
  index: number; hidden: boolean; verdict: Verdict; timeMs: number; memoryKb: number;
  input?: string; expected?: string; actual?: string; stderr?: string;
}
export interface Submission {
  id: string; problemId: string; contestId: string | null; language: string; code: string; verdict: Verdict;
  passedCount: number; totalCount: number; score: number; runtimeMs: number | null; memoryKb: number | null;
  compileOutput: string | null; results: TestResultView[] | null; createdAt: string; judgedAt: string | null;
  problem: { title: string; slug: string };
}
export interface SubmissionRow {
  id: string; problemId: string; contestId: string | null; language: string; verdict: Verdict; passedCount: number;
  totalCount: number; score: number; runtimeMs: number | null; memoryKb: number | null; createdAt: string;
  problem: { title: string; slug: string }; user?: { id: string; name: string; email: string; rollNumber: string | null };
}
export interface RunTest { id: string; verdict: Verdict; timeMs: number; memoryKb: number; stdout: string; stderr: string; exitCode: number; input: string; expected: string | null }
export interface RunResult {
  id: string; status: "PENDING" | "DONE"; language: string;
  result: null | { verdict: Verdict; compileOutput: string | null; runtimeMs: number; memoryKb: number; passedCount: number; totalCount: number; tests: RunTest[] };
}

export type ExamState = "ACTIVE" | "WAITING_PHONE" | "PHONE_AWAY" | "APP_OFFLINE" | "LOCKED" | "ENDED";
export interface ExamView {
  id: string; contestId: string; state: ExamState; startedAt: string; endedAt: string | null; lockReason: string | null; violationCount: number; maxViolations: number;
  requirePhone: boolean; laptopDevice: string; phoneDevice: string | null; endTime: string;
}

export type ContestStatus = "UPCOMING" | "RUNNING" | "ENDED";
export interface ContestListItem {
  id: string; title: string; description: string; startTime: string; endTime: string; status: ContestStatus;
  problemCount: number; participantCount: number; registered: boolean; penaltyMinutes: number;
  batches: string[]; secureMode: boolean; requirePhone: boolean; maxViolations: number;
}
export interface ContestDetail extends ContestListItem {
  rules: string; serverTime: string; examFinished: boolean;
  problems: Array<{ id: string; slug: string; title: string; topic: string; label: string; points: number; my: { solved: boolean; wrongAttempts: number } | null }>;
}
export interface Paged<T> { rows: T[]; total: number; page: number; limit: number }

export interface ChatMessage {
  id: string; problemId: string; userId: string; content: string; parentId: string | null;
  createdAt: string; editedAt: string | null; deletedAt: string | null;
  user: { id: string; name: string; role: Role; avatarUrl: string | null };
}
