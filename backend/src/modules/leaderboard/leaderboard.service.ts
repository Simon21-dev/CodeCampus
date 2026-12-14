/**
 * Leaderboards on Redis sorted sets.
 *
 * Why this replaces Kafka + Zookeeper + Debezium from the original skeleton:
 * those three JVM services need ~1.5–2 GB of RAM just to stream submission rows into Redis.
 * Here the API updates Redis directly at the single moment a verdict is stored, which is the
 * same event Debezium was capturing. Postgres (ProblemSolve / ContestProblemResult) stays the
 * source of truth, so any leaderboard can be rebuilt from SQL if Redis is flushed.
 *
 * Cost: O(log N) per update, O(log N + page) per read, a few KB of Redis memory per 1000 users.
 *
 * Practice score  = solved * 1e10 + (9_999_999_999 - lastSolveEpochSeconds)
 *   → more problems solved ranks higher; ties broken by who reached that count first.
 * Contest score   = points * 1e6 - penaltyMinutes   (ICPC-style)
 */
import { Role } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { redis } from "../../lib/redis";
import { emitToRoom } from "../../lib/realtime";

const PRACTICE_KEY = "lb:practice";
const PRACTICE_SOLVED_KEY = "lb:practice:solved"; // hash userId -> solved count
const contestKey = (id: string) => `lb:contest:${id}`;
const TIME_BASE = 9_999_999_999;

const practiceScore = (solved: number, last: Date) => solved * 1e10 + (TIME_BASE - Math.floor(last.getTime() / 1000));

// ─────────────────────────────── Practice ───────────────────────────────

export async function recordPracticeSolve(userId: string, solvedAt: Date) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true, isActive: true } });
  if (!user || user.role !== Role.STUDENT || !user.isActive) return; // disabled accounts and faculty testing their own problems are not ranked
  const solved = await redis.hincrby(PRACTICE_SOLVED_KEY, userId, 1);
  await redis.zadd(PRACTICE_KEY, practiceScore(solved, solvedAt), userId);
}

export async function rebuildPracticeLeaderboard() {
  const rows = await prisma.$queryRaw<Array<{ userId: string; solved: bigint; last: Date }>>`
    SELECT ps."userId", COUNT(*)::bigint AS solved, MAX(ps."firstSolvedAt") AS last
    FROM "ProblemSolve" ps
    JOIN "User" u ON u.id = ps."userId"
    JOIN "Problem" p ON p.id = ps."problemId"
    WHERE u.role = 'STUDENT' AND u."isActive" = true AND p."isPublished" = true
    GROUP BY ps."userId"`;
  const pipe = redis.multi().del(PRACTICE_KEY, PRACTICE_SOLVED_KEY);
  for (const r of rows) {
    pipe.zadd(PRACTICE_KEY, practiceScore(Number(r.solved), r.last), r.userId);
    pipe.hset(PRACTICE_SOLVED_KEY, r.userId, Number(r.solved));
  }
  await pipe.exec();
  return rows.length;
}

export async function getPracticeLeaderboard(page: number, limit: number, meId?: string) {
  if (!(await redis.exists(PRACTICE_KEY))) await rebuildPracticeLeaderboard();
  const start = (page - 1) * limit;
  const [ids, total] = await Promise.all([
    redis.zrevrange(PRACTICE_KEY, start, start + limit - 1),
    redis.zcard(PRACTICE_KEY),
  ]);
  const rows = await decoratePractice(ids, start);
  let me = null;
  if (meId) {
    const rank = await redis.zrevrank(PRACTICE_KEY, meId);
    if (rank !== null) me = (await decoratePractice([meId], rank))[0] ?? null;
  }
  return { rows, total, page, limit, me };
}

async function decoratePractice(ids: string[], offset: number) {
  if (!ids.length) return [];
  const [users, solvedCounts, attempts] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, batch: true, avatarUrl: true } }),
    redis.hmget(PRACTICE_SOLVED_KEY, ...ids),
    prisma.submission.groupBy({ by: ["userId"], where: { userId: { in: ids }, contestId: null }, _count: { _all: true } }),
  ]);
  const lastSolve = await prisma.problemSolve.groupBy({ by: ["userId"], where: { userId: { in: ids } }, _max: { firstSolvedAt: true } });
  const byId = new Map(users.map((u) => [u.id, u]));
  const attemptsBy = new Map(attempts.map((a) => [a.userId, a._count._all]));
  const lastBy = new Map(lastSolve.map((l) => [l.userId, l._max.firstSolvedAt]));
  return ids.map((id, i) => {
    const solved = Number(solvedCounts[i] ?? 0);
    const subs = attemptsBy.get(id) ?? 0;
    return {
      rank: offset + i + 1,
      userId: id,
      name: byId.get(id)?.name ?? "Unknown",
      batch: byId.get(id)?.batch ?? null,
      avatarUrl: byId.get(id)?.avatarUrl ?? null,
      solved,
      submissions: subs,
      acceptanceRate: subs ? Math.round((solved / subs) * 1000) / 10 : 0,
      lastSolvedAt: lastBy.get(id) ?? null,
    };
  });
}

// ─────────────────────────────── Contests ───────────────────────────────

/**
 * Applies a judged contest submission to the contestant's standing.
 * Only submissions made while the contest was running count. Compilation and internal
 * errors are not penalised (ICPC convention).
 */
export async function applyContestVerdict(sub: { contestId: string; userId: string; problemId: string; verdict: string; createdAt: Date }) {
  const contest = await prisma.contest.findUnique({ where: { id: sub.contestId } });
  if (!contest || sub.createdAt < contest.startTime || sub.createdAt > contest.endTime) return;
  const cp = await prisma.contestProblem.findUnique({ where: { contestId_problemId: { contestId: sub.contestId, problemId: sub.problemId } } });
  if (!cp) return;

  const key = { contestId_userId_problemId: { contestId: sub.contestId, userId: sub.userId, problemId: sub.problemId } };
  const current = await prisma.contestProblemResult.findUnique({ where: key });
  if (current?.solved) return;

  if (sub.verdict === "ACCEPTED") {
    const wrong = current?.wrongAttempts ?? 0;
    const minutes = Math.floor((sub.createdAt.getTime() - contest.startTime.getTime()) / 60_000);
    const penalty = minutes + wrong * contest.penaltyMinutes;
    await prisma.contestProblemResult.upsert({
      where: key,
      create: { contestId: sub.contestId, userId: sub.userId, problemId: sub.problemId, wrongAttempts: 0, solved: true, solvedAt: sub.createdAt, points: cp.points, penalty },
      update: { solved: true, solvedAt: sub.createdAt, points: cp.points, penalty },
    });
  } else if (sub.verdict !== "COMPILATION_ERROR" && sub.verdict !== "INTERNAL_ERROR") {
    await prisma.contestProblemResult.upsert({
      where: key,
      create: { contestId: sub.contestId, userId: sub.userId, problemId: sub.problemId, wrongAttempts: 1 },
      update: { wrongAttempts: { increment: 1 } },
    });
  } else {
    return;
  }

  const totals = await prisma.contestProblemResult.aggregate({
    where: { contestId: sub.contestId, userId: sub.userId, solved: true },
    _sum: { points: true, penalty: true },
  });
  await redis.zadd(contestKey(sub.contestId), (totals._sum.points ?? 0) * 1e6 - (totals._sum.penalty ?? 0), sub.userId);
  emitToRoom(`contest:${sub.contestId}`, "contest:standings", { contestId: sub.contestId });
}

export async function ensureContestParticipant(contestId: string, userId: string) {
  // Registered users appear on the board with 0 points until they solve something.
  await redis.zadd(contestKey(contestId), "NX", 0, userId);
}

export async function rebuildContestLeaderboard(contestId: string) {
  const [participants, totals] = await Promise.all([
    prisma.contestParticipant.findMany({ where: { contestId }, select: { userId: true } }),
    prisma.contestProblemResult.groupBy({ by: ["userId"], where: { contestId, solved: true }, _sum: { points: true, penalty: true } }),
  ]);
  const pipe = redis.multi().del(contestKey(contestId));
  for (const p of participants) pipe.zadd(contestKey(contestId), 0, p.userId);
  for (const t of totals) pipe.zadd(contestKey(contestId), (t._sum.points ?? 0) * 1e6 - (t._sum.penalty ?? 0), t.userId);
  await pipe.exec();
}

export async function getContestLeaderboard(contestId: string, page: number, limit: number) {
  if (!(await redis.exists(contestKey(contestId)))) await rebuildContestLeaderboard(contestId);
  const start = (page - 1) * limit;
  const [ids, total] = await Promise.all([
    redis.zrevrange(contestKey(contestId), start, start + limit - 1),
    redis.zcard(contestKey(contestId)),
  ]);
  const [users, results, problems] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, batch: true } }),
    prisma.contestProblemResult.findMany({ where: { contestId, userId: { in: ids } } }),
    prisma.contestProblem.findMany({ where: { contestId }, orderBy: { order: "asc" }, select: { problemId: true, label: true, points: true } }),
  ]);
  const byUser = new Map(users.map((u) => [u.id, u]));
  const rows = ids.map((id, i) => {
    const mine = results.filter((r) => r.userId === id);
    const solvedRows = mine.filter((r) => r.solved);
    return {
      rank: start + i + 1,
      userId: id,
      name: byUser.get(id)?.name ?? "Unknown",
      batch: byUser.get(id)?.batch ?? null,
      points: solvedRows.reduce((s, r) => s + r.points, 0),
      penalty: solvedRows.reduce((s, r) => s + r.penalty, 0),
      solved: solvedRows.length,
      problems: Object.fromEntries(
        mine.map((r) => [r.problemId, { solved: r.solved, wrongAttempts: r.wrongAttempts, solvedAt: r.solvedAt, penalty: r.penalty }]),
      ),
    };
  });
  return { rows, total, page, limit, problems };
}

export async function clearContestLeaderboard(contestId: string) {
  await redis.del(contestKey(contestId));
}
