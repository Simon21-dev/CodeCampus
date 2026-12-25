import fs from "fs/promises";
import path from "path";
import { config } from "./config";
import { LANGUAGES, javaMainClass } from "./languages";
import { anyMatches, decimalsMatch, outputsMatch } from "./compare";
import { openPermissions, prepareJobDir, runContainer } from "./sandbox";
import type { FinalVerdict, JudgeJob, JudgeResult, TestResult, TestVerdict } from "./types";

const PREVIEW_BYTES = 8 * 1024;
const EXECUTE_OUTPUT_BYTES = 64 * 1024; // runs without an expected answer (playground, output generator)
const SIGKILL_EXIT = 137; // timeout -s KILL, or the kernel OOM killer
const SIGXFSZ_EXIT = 153; // output file size limit (ulimit -f) exceeded

const readText = async (p: string, max = PREVIEW_BYTES) => {
  try {
    const fh = await fs.open(p, "r");
    try {
      const buf = Buffer.alloc(max);
      const { bytesRead } = await fh.read(buf, 0, max, 0);
      return buf.subarray(0, bytesRead).toString("utf8");
    } finally { await fh.close(); }
  } catch { return ""; }
};
const readFull = async (p: string) => { try { return await fs.readFile(p, "utf8"); } catch { return ""; } };

const fail = (job: JudgeJob, verdict: FinalVerdict, error: string): JudgeResult => ({
  jobId: job.jobId, kind: job.kind, verdict, compileOutput: null, error,
  runtimeMs: 0, memoryKb: 0, passedCount: 0, totalCount: job.tests.length, tests: [],
});

/** Compares one output. CUSTOM is decided afterwards by the checker program (see runChecker). */
function matches(job: JudgeJob, actual: string, expected: string): boolean {
  const c = job.checker;
  if (c?.type === "DECIMAL") return decimalsMatch(actual, expected, c.tolerance);
  if (c?.type === "MULTIPLE") return anyMatches(actual, expected);
  if (c?.type === "CUSTOM") return true;
  return outputsMatch(actual, expected);
}

/**
 * Runs the faculty checker in its own sandbox, once per test that ran cleanly. It reads
 * {"input","expected","output"} as JSON on stdin and prints OK, or anything else for wrong.
 * Returns an error message if the checker itself failed: that is never the student's fault.
 */
async function runChecker(job: JudgeJob, tests: TestResult[], outputs: string[]): Promise<string | null> {
  if (job.checker?.type !== "CUSTOM") return null;
  const ran = tests.flatMap((t, i) => (t.verdict === "ACCEPTED" ? [i] : []));
  if (!ran.length) return null;
  const res = await judge({
    jobId: `${job.jobId}-check`, kind: "RUN", language: job.checker.language, code: job.checker.code,
    timeLimitMs: 5000, memoryLimitMb: 256,
    tests: ran.map((i) => ({ id: String(i), input: JSON.stringify({ input: job.tests[i].input, expected: job.tests[i].expectedOutput, output: outputs[i] }), expectedOutput: null })),
  });
  if (res.verdict !== "EXECUTED") return `The checker for this problem failed (${res.verdict}). Tell your faculty.`;
  res.tests.forEach((r, n) => { if (!/^OK\b/i.test(r.stdout.trim())) tests[ran[n]].verdict = "WRONG_ANSWER"; });
  return null;
}

export async function judge(job: JudgeJob): Promise<JudgeResult> {
  const lang = LANGUAGES[job.language];
  if (!lang) return fail(job, "COMPILATION_ERROR", `Unsupported language: ${job.language}`);
  if (!job.tests.length) return fail(job, "INTERNAL_ERROR", "No test cases");

  const dir = await prepareJobDir(job.jobId);
  try {
    const sourceName = lang.sourceFile(job.code);
    await fs.writeFile(path.join(dir, sourceName), job.code);
    await Promise.all(job.tests.map((t, i) => fs.writeFile(path.join(dir, "in", `${i + 1}.txt`), t.input)));
    await openPermissions(dir);

    const tlMs = Math.round(job.timeLimitMs * lang.timeFactor + lang.startupMs);
    const memLimitKb = (job.memoryLimitMb + lang.memoryAllowanceMb) * 1024;
    // Container ceiling: the problem limit plus runtime overhead, never less than what
    // javac/tsc need to compile. The per-test MLE verdict uses the measured peak RSS.
    const containerMb = Math.max(512, job.memoryLimitMb + lang.memoryAllowanceMb + 128);
    const wallTimeoutMs = 35_000 + job.tests.length * (tlMs + 1000);

    const args = [job.language, (tlMs / 1000).toFixed(3), String(job.tests.length), String(job.memoryLimitMb)];
    if (job.language === "java") args.push(javaMainClass(job.code));

    const run = await runContainer({ name: `cc-${job.jobId}`, dir, args, memoryMb: containerMb, wallTimeoutMs });

    const statusRaw = (await readText(path.join(dir, "compile.status"))).trim();
    if (statusRaw === "") {
      const why = run.timedOut ? "Judging exceeded the overall time budget" : `Sandbox failed to start: ${run.dockerStderr.trim() || `exit ${run.exitCode}`}`;
      if (!run.timedOut) return fail(job, "INTERNAL_ERROR", why);
    } else if (statusRaw !== "0") {
      const log = await readText(path.join(dir, "compile.log"), 16 * 1024);
      return {
        ...fail(job, "COMPILATION_ERROR", ""),
        compileOutput: statusRaw === "137" ? "Compilation timed out (30 s)" : log.trim() || "Compilation failed",
        error: undefined,
      };
    }

    const tests: TestResult[] = [];
    const outputs: string[] = [];
    let wallKillReported = false;
    for (let i = 0; i < job.tests.length; i++) {
      const t = job.tests[i];
      const meta = (await readText(path.join(dir, "out", `${i + 1}.meta`))).trim();
      if (!meta) {
        // The wall-clock kill switch stopped the container: the test that was running
        // is reported as TLE, the ones that never ran as SKIPPED.
        const verdict: TestVerdict = run.timedOut && !wallKillReported ? "TIME_LIMIT_EXCEEDED" : "SKIPPED";
        if (verdict === "TIME_LIMIT_EXCEEDED") wallKillReported = true;
        tests.push({ id: t.id, verdict, timeMs: verdict === "SKIPPED" ? 0 : tlMs, memoryKb: 0, stdout: "", stderr: "", exitCode: -1 });
        continue;
      }
      const [codeS, timeS, memS] = meta.split(/\s+/);
      const exitCode = Number(codeS);
      const timeMs = Number(timeS) || 0;
      const memoryKb = Number(memS) || 0;
      const stdoutFull = t.expectedOutput !== null ? await readFull(path.join(dir, "out", `${i + 1}.out`)) : "";
      outputs[i] = stdoutFull;
      const stdout = t.expectedOutput !== null ? stdoutFull.slice(0, PREVIEW_BYTES) : await readText(path.join(dir, "out", `${i + 1}.out`), EXECUTE_OUTPUT_BYTES);
      const stderr = await readText(path.join(dir, "out", `${i + 1}.err`), 4096);

      let verdict: TestVerdict;
      if (exitCode === SIGKILL_EXIT && timeMs >= tlMs * 0.95) verdict = "TIME_LIMIT_EXCEEDED";
      else if (memoryKb > memLimitKb || exitCode === SIGKILL_EXIT) verdict = "MEMORY_LIMIT_EXCEEDED";
      else if (exitCode === SIGXFSZ_EXIT) verdict = "RUNTIME_ERROR";
      else if (exitCode !== 0) verdict = "RUNTIME_ERROR";
      else if (t.expectedOutput === null) verdict = "EXECUTED";
      else verdict = matches(job, stdoutFull, t.expectedOutput) ? "ACCEPTED" : "WRONG_ANSWER";

      tests.push({
        id: t.id, verdict, timeMs: Math.min(timeMs, tlMs), memoryKb, exitCode,
        stdout, stderr: exitCode === SIGXFSZ_EXIT ? "Output limit exceeded (8 MB)" : stderr,
      });
    }

    const checkerError = await runChecker(job, tests, outputs);
    if (checkerError) return fail(job, "INTERNAL_ERROR", checkerError);

    const firstBad = tests.find((t) => t.verdict !== "ACCEPTED" && t.verdict !== "EXECUTED" && t.verdict !== "SKIPPED");
    const allExecuted = tests.every((t) => t.verdict === "EXECUTED");
    const verdict: FinalVerdict = firstBad ? (firstBad.verdict as FinalVerdict) : allExecuted ? "EXECUTED" : "ACCEPTED";

    return {
      jobId: job.jobId, kind: job.kind, verdict, compileOutput: null,
      runtimeMs: Math.max(0, ...tests.map((t) => t.timeMs)),
      memoryKb: Math.max(0, ...tests.map((t) => t.memoryKb)),
      passedCount: tests.filter((t) => t.verdict === "ACCEPTED").length,
      totalCount: tests.length,
      tests,
    };
  } finally {
    if (!config.keepJobDirs) await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}
