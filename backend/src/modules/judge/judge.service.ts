import crypto from "crypto";
import { Prisma, Problem, Verdict } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { redis } from "../../lib/redis";
import { AppError, badRequest } from "../../lib/http";
import { JOBS_QUEUE, RESULTS_QUEUE, STATUS_QUEUE, consume, publish, rabbitReady } from "../../lib/rabbitmq";
import { emitToUser } from "../../lib/realtime";
import { LANGUAGE_IDS } from "../../config/languages";
import { applyContestVerdict, recordPracticeSolve } from "../leaderboard/leaderboard.service";
import type { Checker, JudgeJob, JudgeResult } from "./judge.types";

const RUN_TTL_SECONDS = 15 * 60;
const runKey = (id: string) => `run:${id}`;
const MAX_OUTPUT_PREVIEW = 4000;

function assertQueue() {
  if (!rabbitReady()) throw new AppError("The judge queue is temporarily unavailable. Try again shortly.", 503, "QUEUE_DOWN");
}

export function assertLanguage(problem: { languages: string[] }, language: string) {
  if (!LANGUAGE_IDS.includes(language as never)) throw badRequest(`Unsupported language: ${language}`);
  if (problem.languages.length && !problem.languages.includes(language)) {
    throw badRequest(`This problem does not accept ${language}`);
  }
}

function checkerFor(p: Pick<Problem, "checkerType" | "checkerTolerance" | "checkerLanguage" | "checkerCode">): Checker {
  if (p.checkerType === "DECIMAL") return { type: "DECIMAL", tolerance: p.checkerTolerance };
  if (p.checkerType === "CUSTOM") return { type: "CUSTOM", language: p.checkerLanguage ?? "", code: p.checkerCode ?? "" };
  return { type: p.checkerType };
}

/** Queue a graded submission against ALL test cases (visible + hidden). */
export async function createSubmission(input: { userId: string; problemId: string; contestId?: string | null; language: string; code: string }) {
  assertQueue();
  const problem = await prisma.problem.findUniqueOrThrow({
    where: { id: input.problemId },
    include: { testCases: { orderBy: [{ isHidden: "asc" }, { order: "asc" }] } },
  });
  assertLanguage(problem, input.language);
  if (!problem.testCases.length) throw badRequest("This problem has no test cases yet");

  const sub = await prisma.submission.create({
    data: {
      userId: input.userId, problemId: problem.id, contestId: input.contestId ?? null,
      language: input.language, code: input.code, verdict: Verdict.PENDING, totalCount: problem.testCases.length,
    },
  });

  const job: JudgeJob = {
    jobId: sub.id,
    kind: "SUBMISSION",
    language: input.language,
    code: input.code,
    timeLimitMs: problem.timeLimitMs,
    memoryLimitMb: problem.memoryLimitMb,
    tests: problem.testCases.map((t) => ({ id: t.id, input: t.input, expectedOutput: t.expectedOutput })),
    checker: checkerFor(problem),
  };
  publish(JOBS_QUEUE, job);
  return sub;
}

/**
 * "Run" = try code against the visible samples (or custom stdin) without it counting as a
 * submission. Results live in Redis for 15 minutes only.
 */
export async function createRun(input: {
  userId: string; language: string; code: string;
  problemId?: string; customInput?: string | null;
  /** Faculty tool: run a reference solution on many inputs to produce expected outputs. */
  generatorInputs?: string[]; timeLimitMs?: number;
}) {
  assertQueue();
  if (!LANGUAGE_IDS.includes(input.language as never)) throw badRequest(`Unsupported language: ${input.language}`);

  let tests: JudgeJob["tests"] = [];
  let timeLimitMs = 2000;
  let memoryLimitMb = 256;
  let checker: Checker | undefined;
  let samples: Array<{ id: string; input: string; expectedOutput: string | null }> = [];

  if (input.problemId) {
    const problem = await prisma.problem.findUniqueOrThrow({
      where: { id: input.problemId },
      include: { testCases: { where: { isHidden: false }, orderBy: { order: "asc" } } },
    });
    assertLanguage(problem, input.language);
    timeLimitMs = problem.timeLimitMs;
    memoryLimitMb = problem.memoryLimitMb;
    checker = checkerFor(problem);
    samples = problem.testCases.map((t) => ({ id: t.id, input: t.input, expectedOutput: t.expectedOutput }));
  }
  if (input.generatorInputs?.length) {
    tests = input.generatorInputs.map((inp, i) => ({ id: `gen${i + 1}`, input: inp, expectedOutput: null }));
    timeLimitMs = input.timeLimitMs ?? timeLimitMs;
  } else if (input.customInput !== undefined && input.customInput !== null) {
    tests = [{ id: "custom", input: input.customInput, expectedOutput: null }];
  } else {
    tests = samples;
  }
  if (!tests.length) tests = [{ id: "custom", input: "", expectedOutput: null }];

  const jobId = `run_${crypto.randomUUID()}`;
  const record = {
    id: jobId, userId: input.userId, status: "PENDING", language: input.language, createdAt: new Date().toISOString(),
    generator: !!input.generatorInputs?.length,
    tests: tests.map((t) => ({ id: t.id, input: t.input, expectedOutput: t.expectedOutput })),
    result: null as unknown,
  };
  await redis.set(runKey(jobId), JSON.stringify(record), "EX", RUN_TTL_SECONDS);
  publish(JOBS_QUEUE, { jobId, kind: "RUN", language: input.language, code: input.code, timeLimitMs, memoryLimitMb, tests, checker } satisfies JudgeJob);
  return { id: jobId, status: "PENDING" };
}

export async function getRun(id: string, userId: string) {
  const raw = await redis.get(runKey(id));
  if (!raw) return null;
  const rec = JSON.parse(raw);
  if (rec.userId !== userId) return null;
  return rec;
}

const truncate = (s: string, max = MAX_OUTPUT_PREVIEW) => (s.length > max ? `${s.slice(0, max)}\n…(truncated)` : s);
const GENERATOR_MAX_OUTPUT = 60 * 1024;

/** Handle a result message from the worker. */
async function handleResult(result: JudgeResult) {
  if (result.kind === "RUN") return handleRunResult(result);

  const sub = await prisma.submission.findUnique({
    where: { id: result.jobId },
    include: { problem: { include: { testCases: { orderBy: [{ isHidden: "asc" }, { order: "asc" }] } } } },
  });
  if (!sub) return;
  if (sub.verdict !== Verdict.PENDING && sub.verdict !== Verdict.RUNNING) return; // duplicate delivery

  const caseById = new Map(sub.problem.testCases.map((t) => [t.id, t]));
  // Hidden tests: store verdict and resource usage only — never input, expected or output.
  const tests = result.tests.map((t, i) => {
    const tc = caseById.get(t.id);
    const base = { index: i + 1, hidden: tc?.isHidden ?? true, verdict: t.verdict, timeMs: t.timeMs, memoryKb: t.memoryKb };
    if (!tc || tc.isHidden) return base;
    return { ...base, input: tc.input, expected: tc.expectedOutput, actual: truncate(t.stdout), stderr: truncate(t.stderr) };
  });

  const verdict = (Object.values(Verdict) as string[]).includes(result.verdict) ? (result.verdict as Verdict) : Verdict.INTERNAL_ERROR;
  const total = result.totalCount || sub.totalCount;
  const updated = await prisma.submission.update({
    where: { id: sub.id },
    data: {
      verdict,
      passedCount: result.passedCount,
      totalCount: total,
      score: total ? Math.round((result.passedCount / total) * 100) : 0,
      runtimeMs: result.runtimeMs,
      memoryKb: result.memoryKb,
      compileOutput: result.compileOutput ? truncate(result.compileOutput) : result.error ?? null,
      results: tests as Prisma.InputJsonValue,
      judgedAt: new Date(),
    },
  });

  if (verdict === Verdict.ACCEPTED) {
    const { count: created } = await prisma.problemSolve.createMany({
      data: { userId: sub.userId, problemId: sub.problemId, firstSolvedAt: sub.createdAt }, skipDuplicates: true, // already solved
    });
    if (created && sub.problem.isPublished) await recordPracticeSolve(sub.userId);
  }
  if (sub.contestId) {
    await applyContestVerdict({ contestId: sub.contestId, userId: sub.userId, problemId: sub.problemId });
  }

  emitToUser(sub.userId, "submission:update", {
    id: updated.id, problemId: updated.problemId, contestId: updated.contestId, verdict: updated.verdict,
    passedCount: updated.passedCount, totalCount: updated.totalCount,
  });
}

async function handleRunResult(result: JudgeResult) {
  const raw = await redis.get(runKey(result.jobId));
  if (!raw) return;
  const rec = JSON.parse(raw);
  rec.status = "DONE";
  rec.result = {
    verdict: result.verdict,
    compileOutput: result.compileOutput ? truncate(result.compileOutput) : result.error ?? null,
    runtimeMs: result.runtimeMs,
    memoryKb: result.memoryKb,
    passedCount: result.passedCount,
    totalCount: result.totalCount,
    tests: result.tests.map((t) => {
      const src = rec.tests.find((x: { id: string }) => x.id === t.id);
      // Generator runs return full outputs (up to 60 KB) so faculty can use them as expected answers.
      const stdout = rec.generator ? (t.stdout.length > GENERATOR_MAX_OUTPUT ? truncate(t.stdout, GENERATOR_MAX_OUTPUT) : t.stdout) : truncate(t.stdout);
      return { ...t, stdout, stderr: truncate(t.stderr), input: rec.generator ? "" : src?.input ?? "", expected: src?.expectedOutput ?? null };
    }),
  };
  await redis.set(runKey(result.jobId), JSON.stringify(rec), "EX", RUN_TTL_SECONDS);
  emitToUser(rec.userId, "run:update", { id: rec.id, status: "DONE" });
}

export async function startResultConsumer() {
  await consume(RESULTS_QUEUE, async (msg) => {
    const payload = JSON.parse(msg.content.toString()) as JudgeResult;
    await handleResult(payload);
  });
  // Mark "picked up" status so the UI can show "Running…"
  await consume(STATUS_QUEUE, async (msg) => {
    const { jobId } = JSON.parse(msg.content.toString()) as { jobId: string };
    if (jobId.startsWith("run_")) return;
    await prisma.submission.updateMany({ where: { id: jobId, verdict: Verdict.PENDING }, data: { verdict: Verdict.RUNNING } });
  });
}
