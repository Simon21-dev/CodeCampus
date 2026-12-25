import { Prisma, Role } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { forbidden, notFound } from "../../lib/http";
import type { AuthUser } from "../../middlewares/auth";

export function slugify(title: string) {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 100) || "problem";
}

export async function uniqueSlug(title: string, requested?: string, excludeId?: string) {
  const root = requested || slugify(title);
  let slug = root;
  for (let i = 2; ; i++) {
    const clash = await prisma.problem.findFirst({ where: { slug, ...(excludeId ? { NOT: { id: excludeId } } : {}) }, select: { id: true } });
    if (!clash) return slug;
    slug = `${root}-${i}`;
  }
}

/** Contests (started) that include this problem and that the user joined. */
async function contestAccess(problemId: string, userId: string) {
  return prisma.contestProblem.findFirst({
    where: {
      problemId,
      contest: { startTime: { lte: new Date() }, participants: { some: { userId } } },
    },
    select: { contestId: true },
  });
}

/**
 * Who may open a problem: anyone for published problems; admins always; otherwise only
 * participants of a contest that includes it, once that contest has started.
 */
export async function assertCanView(problem: { id: string; isPublished: boolean }, auth?: AuthUser) {
  if (problem.isPublished || auth?.role === Role.ADMIN) return;
  if (auth && (await contestAccess(problem.id, auth.id))) return;
  throw notFound("Problem not found");
}

/** Problems that belong to a contest that is running right now. Discussion is locked for them. */
export async function runningContestFor(problemId: string) {
  const now = new Date();
  return prisma.contestProblem.findFirst({
    where: { problemId, contest: { startTime: { lte: now }, endTime: { gt: now } } },
    select: { contest: { select: { id: true, title: true, endTime: true } } },
  });
}

export async function getStudentView(slugOrId: string, auth?: AuthUser) {
  const problem = await prisma.problem.findFirst({
    where: { OR: [{ slug: slugOrId }, { id: slugOrId }] },
    include: {
      testCases: { where: { isHidden: false }, orderBy: { order: "asc" }, select: { id: true, input: true, expectedOutput: true, explanation: true } },
      _count: { select: { testCases: true } },
    },
  });
  if (!problem) throw notFound("Problem not found");
  await assertCanView(problem, auth);

  const [stats, solved, running] = await Promise.all([
    prisma.submission.groupBy({ by: ["verdict"], where: { problemId: problem.id }, _count: { _all: true } }),
    auth ? prisma.problemSolve.findUnique({ where: { userId_problemId: { userId: auth.id, problemId: problem.id } } }) : null,
    runningContestFor(problem.id),
  ]);
  const total = stats.reduce((s, r) => s + r._count._all, 0);
  const accepted = stats.find((s) => s.verdict === "ACCEPTED")?._count._all ?? 0;

  const { testCases, _count, createdById, checkerCode, checkerLanguage, ...rest } = problem;
  return {
    ...rest,
    samples: testCases,
    hiddenCount: _count.testCases - testCases.length,
    totalTestCount: _count.testCases,
    stats: { submissions: total, accepted, acceptanceRate: total ? Math.round((accepted / total) * 1000) / 10 : 0 },
    solved: !!solved,
    activeContest: running?.contest ?? null,
  };
}

export async function list(params: {
  q?: string; tag?: string; topic?: string; status?: "solved" | "unsolved";
  includeDrafts: boolean; skip: number; limit: number; userId?: string;
}) {
  const where: Prisma.ProblemWhereInput = {
    ...(params.includeDrafts ? {} : { isPublished: true }),
    ...(params.q ? { OR: [{ title: { contains: params.q, mode: "insensitive" } }, { tags: { has: params.q } }, { topic: { contains: params.q, mode: "insensitive" } }] } : {}),
    ...(params.tag ? { tags: { has: params.tag } } : {}),
    ...(params.topic ? { topic: params.topic } : {}),
    ...(params.userId && params.status === "solved" ? { solves: { some: { userId: params.userId } } } : {}),
    ...(params.userId && params.status === "unsolved" ? { solves: { none: { userId: params.userId } } } : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.problem.findMany({
      where, skip: params.skip, take: params.limit, orderBy: { createdAt: "desc" },
      select: { id: true, slug: true, title: true, topic: true, tags: true, isPublished: true, createdAt: true, languages: true },
    }),
    prisma.problem.count({ where }),
  ]);
  const ids = rows.map((r) => r.id);
  const [subs, accepted, solved] = await Promise.all([
    prisma.submission.groupBy({ by: ["problemId"], where: { problemId: { in: ids } }, _count: { _all: true } }),
    prisma.submission.groupBy({ by: ["problemId"], where: { problemId: { in: ids }, verdict: "ACCEPTED" }, _count: { _all: true } }),
    params.userId ? prisma.problemSolve.findMany({ where: { userId: params.userId, problemId: { in: ids } }, select: { problemId: true } }) : [],
  ]);
  const subBy = new Map(subs.map((s) => [s.problemId, s._count._all]));
  const accBy = new Map(accepted.map((s) => [s.problemId, s._count._all]));
  const solvedSet = new Set(solved.map((s) => s.problemId));
  return {
    rows: rows.map((r) => {
      const t = subBy.get(r.id) ?? 0;
      const a = accBy.get(r.id) ?? 0;
      return { ...r, submissions: t, acceptanceRate: t ? Math.round((a / t) * 1000) / 10 : null, solved: solvedSet.has(r.id) };
    }),
    total,
  };
}

export function ensureAdmin(auth?: AuthUser) {
  if (auth?.role !== Role.ADMIN) throw forbidden();
}
