/**
 * Performance analytics (slide 7: "score aggregation + topic-wise trends + class insights").
 * Everything is computed with a handful of indexed aggregate queries on demand — no extra
 * services or background jobs.
 */
import { Router } from "express";
import { prisma } from "../../lib/prisma";
import { redis } from "../../lib/redis";
import { ok } from "../../lib/http";
import { requireAdmin, requireAuth } from "../../middlewares/auth";

const router = Router();
const DAYS = 30;

type DayRow = { day: Date; total: bigint; accepted: bigint };

function fillDays(rows: DayRow[]) {
  const map = new Map(rows.map((r) => [r.day.toISOString().slice(0, 10), r]));
  const out: Array<{ date: string; submissions: number; accepted: number }> = [];
  for (let i = DAYS - 1; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10);
    const r = map.get(d);
    out.push({ date: d, submissions: Number(r?.total ?? 0), accepted: Number(r?.accepted ?? 0) });
  }
  return out;
}

function streak(days: Array<{ date: string; submissions: number }>) {
  let s = 0;
  for (let i = days.length - 1; i >= 0; i--) {
    if (days[i].submissions > 0) s++;
    else if (i === days.length - 1) continue; // today may still be empty
    else break;
  }
  return s;
}

router.get("/me", requireAuth, async (req, res) => {
  const userId = req.auth!.id;
  const since = new Date(Date.now() - DAYS * 86_400_000);

  const [total, solved, verdicts, languages, perDay, topics, recent, rank, totalProblems] = await Promise.all([
    prisma.submission.count({ where: { userId } }),
    prisma.problemSolve.count({ where: { userId } }),
    prisma.submission.groupBy({ by: ["verdict"], where: { userId }, _count: { _all: true } }),
    prisma.submission.groupBy({ by: ["language"], where: { userId }, _count: { _all: true } }),
    prisma.$queryRaw<DayRow[]>`
      SELECT date_trunc('day', "createdAt") AS day, COUNT(*)::bigint AS total,
             COUNT(*) FILTER (WHERE verdict = 'ACCEPTED')::bigint AS accepted
      FROM "Submission" WHERE "userId" = ${userId} AND "createdAt" >= ${since}
      GROUP BY 1 ORDER BY 1`,
    prisma.$queryRaw<Array<{ topic: string; attempted: bigint; solved: bigint }>>`
      SELECT p.topic, COUNT(DISTINCT s."problemId")::bigint AS attempted,
             COUNT(DISTINCT ps."problemId")::bigint AS solved
      FROM "Submission" s
      JOIN "Problem" p ON p.id = s."problemId"
      LEFT JOIN "ProblemSolve" ps ON ps."problemId" = s."problemId" AND ps."userId" = s."userId"
      WHERE s."userId" = ${userId}
      GROUP BY p.topic ORDER BY attempted DESC`,
    prisma.submission.findMany({
      where: { userId }, orderBy: { createdAt: "desc" }, take: 8,
      select: { id: true, verdict: true, language: true, createdAt: true, problem: { select: { title: true, slug: true } } },
    }),
    redis.zrevrank("lb:practice", userId).catch(() => null),
    // Published problems plus any contest-only problems this student solved.
    prisma.problem.count({ where: { OR: [{ isPublished: true }, { solves: { some: { userId } } }] } }),
  ]);

  const accepted = verdicts.find((v) => v.verdict === "ACCEPTED")?._count._all ?? 0;
  const activity = fillDays(perDay);
  ok(res, {
    totals: {
      submissions: total, solved, totalProblems, accepted,
      acceptanceRate: total ? Math.round((accepted / total) * 1000) / 10 : 0,
      rank: rank === null ? null : rank + 1,
      streak: streak(activity),
    },
    verdicts: verdicts.map((v) => ({ verdict: v.verdict, count: v._count._all })),
    languages: languages.map((l) => ({ language: l.language, count: l._count._all })).sort((a, b) => b.count - a.count),
    topics: topics.map((t) => ({ topic: t.topic, attempted: Number(t.attempted), solved: Number(t.solved) })),
    activity,
    recent,
  });
});

router.get("/overview", requireAdmin, async (_req, res) => {
  const since = new Date(Date.now() - DAYS * 86_400_000);
  const [students, problems, submissions, contests, verdicts, perDay, problemStats, activeStudents, topics, languages] = await Promise.all([
    prisma.user.count({ where: { role: "STUDENT" } }),
    prisma.problem.count(),
    prisma.submission.count(),
    prisma.contest.count(),
    prisma.submission.groupBy({ by: ["verdict"], _count: { _all: true } }),
    prisma.$queryRaw<DayRow[]>`
      SELECT date_trunc('day', "createdAt") AS day, COUNT(*)::bigint AS total,
             COUNT(*) FILTER (WHERE verdict = 'ACCEPTED')::bigint AS accepted
      FROM "Submission" WHERE "createdAt" >= ${since} GROUP BY 1 ORDER BY 1`,
    prisma.$queryRaw<Array<{ id: string; title: string; slug: string; attempts: bigint; accepted: bigint; solvers: bigint }>>`
      SELECT p.id, p.title, p.slug, COUNT(s.id)::bigint AS attempts,
             COUNT(s.id) FILTER (WHERE s.verdict = 'ACCEPTED')::bigint AS accepted,
             (SELECT COUNT(*) FROM "ProblemSolve" ps WHERE ps."problemId" = p.id)::bigint AS solvers
      FROM "Problem" p LEFT JOIN "Submission" s ON s."problemId" = p.id
      GROUP BY p.id ORDER BY attempts DESC LIMIT 15`,
    prisma.submission.findMany({ where: { createdAt: { gte: new Date(Date.now() - 7 * 86_400_000) } }, distinct: ["userId"], select: { userId: true } }),
    prisma.$queryRaw<Array<{ topic: string; attempts: bigint; accepted: bigint }>>`
      SELECT p.topic, COUNT(s.id)::bigint AS attempts, COUNT(s.id) FILTER (WHERE s.verdict = 'ACCEPTED')::bigint AS accepted
      FROM "Submission" s JOIN "Problem" p ON p.id = s."problemId"
      GROUP BY p.topic ORDER BY attempts DESC`,
    prisma.submission.groupBy({ by: ["language"], _count: { _all: true } }),
  ]);
  ok(res, {
    totals: { students, problems, submissions, contests, activeStudents7d: activeStudents.length },
    verdicts: verdicts.map((v) => ({ verdict: v.verdict, count: v._count._all })),
    activity: fillDays(perDay),
    problems: problemStats.map((p) => ({
      id: p.id, title: p.title, slug: p.slug, attempts: Number(p.attempts), accepted: Number(p.accepted), solvers: Number(p.solvers),
      acceptanceRate: Number(p.attempts) ? Math.round((Number(p.accepted) / Number(p.attempts)) * 1000) / 10 : 0,
    })),
    topics: topics.map((t) => ({
      topic: t.topic, attempts: Number(t.attempts), accepted: Number(t.accepted),
      acceptanceRate: Number(t.attempts) ? Math.round((Number(t.accepted) / Number(t.attempts)) * 1000) / 10 : 0,
    })),
    languages: languages.map((l) => ({ language: l.language, count: l._count._all })).sort((a, b) => b.count - a.count),
  });
});

export default router;
