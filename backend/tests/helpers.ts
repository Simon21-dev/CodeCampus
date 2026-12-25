import bcrypt from "bcryptjs";
import request from "supertest";
import type { Role } from "@prisma/client";
import { createApp } from "../src/app";
import { prisma } from "../src/lib/prisma";
import { signAccessToken } from "../src/modules/auth/tokens";
import type { JudgeResult } from "../src/modules/judge/judge.types";
import { JOBS_QUEUE, RESULTS_QUEUE, deliver, published } from "./fake-queue";

export const app = createApp();
export const PASSWORD = "Passw0rd123";
const passwordHash = bcrypt.hashSync(PASSWORD, 4); // low cost: test speed only

let n = 0;
export const createUser = (role: Role = "STUDENT", data: { email?: string; isActive?: boolean; batch?: string } = {}) => {
  n += 1;
  return prisma.user.create({ data: { name: `User ${n}`, email: `user${n}@test.local`, role, passwordHash, ...data } });
};

/** A signed-in API client. */
export function as(user: { id: string; role: Role }) {
  const auth = `Bearer ${signAccessToken({ sub: user.id, role: user.role, sid: "test-session" })}`;
  const call = (method: "get" | "post" | "put" | "patch" | "delete") => (path: string, body?: object) =>
    request(app)[method](`/api/v1${path}`).set("Authorization", auth).send(body);
  return { get: call("get"), post: call("post"), put: call("put"), patch: call("patch"), delete: call("delete") };
}

/** Requests from a fresh client IP, so the login rate limits never leak between tests. */
let ip = 0;
export function post(path: string, body?: object, cookies: string[] = []) {
  ip += 1;
  return request(app).post(`/api/v1${path}`).set("X-Forwarded-For", `10.0.${ip >> 8}.${ip & 255}`).set("Cookie", cookies).send(body);
}

/** The "name=value" pair of a cookie set by a response, or undefined if it was not set or was cleared. */
export function cookie(res: request.Response, name: string): string | undefined {
  const all = (res.headers["set-cookie"] ?? []) as unknown as string[];
  const pair = all.find((c) => c.startsWith(`${name}=`))?.split(";")[0];
  return pair === `${name}=` ? undefined : pair;
}

export const SECRET_INPUT = "HIDDEN-INPUT-7f3a";
export const SECRET_OUTPUT = "HIDDEN-OUTPUT-9c1b";

/** A problem with one visible sample and one hidden test. */
export const createProblem = (data: { isPublished?: boolean } = {}) => {
  n += 1;
  return prisma.problem.create({
    data: {
      slug: `problem-${n}`, title: `Problem ${n}`, statement: "Print the answer.", isPublished: true, ...data,
      testCases: {
        create: [
          { input: "sample-in", expectedOutput: "sample-out", isHidden: false, order: 0 },
          { input: SECRET_INPUT, expectedOutput: SECRET_OUTPUT, isHidden: true, order: 1 },
        ],
      },
    },
    include: { testCases: { orderBy: { order: "asc" } } },
  });
};

export const minutesFromNow = (m: number) => new Date(Date.now() + m * 60_000);

/** A contest that is running now unless other times are given. */
export const createContest = (
  problems: Array<{ id: string; points?: number }>,
  participants: Array<{ id: string }> = [],
  data: { startTime?: Date; endTime?: Date; penaltyMinutes?: number; batches?: string[]; secureMode?: boolean; requirePhone?: boolean; maxViolations?: number } = {},
) =>
  prisma.contest.create({
    data: {
      title: "Contest", startTime: minutesFromNow(-60), endTime: minutesFromNow(60), penaltyMinutes: 10, ...data,
      problems: { create: problems.map((p, i) => ({ problemId: p.id, points: p.points ?? 100, order: i, label: String.fromCharCode(65 + i) })) },
      participants: { create: participants.map((u) => ({ userId: u.id })) },
    },
  });

export const code = { language: "python", code: "print(1)" };

/** Send the judge's verdict for a queued submission or run, as the worker would. */
export async function judge(jobId: string, verdict: JudgeResult["verdict"]) {
  const job = published.find((p) => p.queue === JOBS_QUEUE && p.payload.jobId === jobId)?.payload;
  if (!job) throw new Error(`Job ${jobId} was never queued`);
  const accepted = verdict === "ACCEPTED";
  await deliver(RESULTS_QUEUE, {
    jobId, kind: job.kind, verdict, compileOutput: null, runtimeMs: 10, memoryKb: 1000,
    passedCount: accepted ? job.tests.length : 0, totalCount: job.tests.length,
    tests: job.tests.map((t: { id: string; expectedOutput: string }) => ({
      id: t.id, verdict: accepted ? "ACCEPTED" : "WRONG_ANSWER", timeMs: 10, memoryKb: 1000,
      stdout: t.expectedOutput, stderr: `debug ${t.expectedOutput}`, exitCode: 0,
    })),
  } satisfies JudgeResult);
}
