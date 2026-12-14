import { Router } from "express";
import { z } from "zod";
import { Prisma, Role } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { badRequest, forbidden, notFound, ok, pageParams } from "../../lib/http";
import { parse } from "../../middlewares/validate";
import { optionalAuth, requireAdmin, requireAuth } from "../../middlewares/auth";
import {
  clearContestLeaderboard, ensureContestParticipant, getContestLeaderboard,
  rebuildContestLeaderboard, rebuildPracticeLeaderboard,
} from "../leaderboard/leaderboard.service";

const router = Router();

const contestBody = z.object({
  title: z.string().trim().min(3).max(150),
  description: z.string().max(20_000).default(""),
  rules: z.string().max(20_000).default(""),
  startTime: z.coerce.date(),
  endTime: z.coerce.date(),
  penaltyMinutes: z.number().int().min(0).max(120).default(10),
  problems: z.array(z.object({ problemId: z.string().min(1), points: z.number().int().min(1).max(10_000).default(100) }))
    .min(1, "Add at least one problem").max(26),
});
const createSchema = contestBody.refine((c) => c.endTime > c.startTime, { message: "End time must be after start time", path: ["endTime"] })
  .refine((c) => c.endTime.getTime() - c.startTime.getTime() <= 14 * 86_400_000, { message: "A contest can last at most 14 days", path: ["endTime"] })
  .refine((c) => new Set(c.problems.map((p) => p.problemId)).size === c.problems.length, { message: "A problem was added twice", path: ["problems"] });

type Status = "UPCOMING" | "RUNNING" | "ENDED";
const statusOf = (c: { startTime: Date; endTime: Date }, now = new Date()): Status =>
  now < c.startTime ? "UPCOMING" : now <= c.endTime ? "RUNNING" : "ENDED";

const label = (i: number) => String.fromCharCode(65 + i);

router.get("/", optionalAuth, async (req, res) => {
  const { page, limit, skip } = pageParams(req.query, 20);
  const now = new Date();
  const status = String(req.query.status ?? "").toUpperCase();
  const where: Prisma.ContestWhereInput =
    status === "UPCOMING" ? { startTime: { gt: now } }
    : status === "RUNNING" ? { startTime: { lte: now }, endTime: { gte: now } }
    : status === "ENDED" ? { endTime: { lt: now } } : {};
  const [rows, total] = await Promise.all([
    prisma.contest.findMany({
      where, skip, take: limit, orderBy: { startTime: "desc" },
      include: {
        _count: { select: { problems: true, participants: true } },
        participants: req.auth ? { where: { userId: req.auth.id }, select: { userId: true } } : false,
      },
    }),
    prisma.contest.count({ where }),
  ]);
  ok(res, {
    rows: rows.map(({ participants, _count, rules, ...c }) => ({
      ...c, status: statusOf(c, now), problemCount: _count.problems, participantCount: _count.participants,
      registered: Array.isArray(participants) && participants.length > 0,
    })),
    total, page, limit, serverTime: now,
  });
});

router.get("/:id", optionalAuth, async (req, res) => {
  const contest = await prisma.contest.findUnique({
    where: { id: String(req.params.id) },
    include: {
      problems: { orderBy: { order: "asc" }, include: { problem: { select: { id: true, slug: true, title: true, topic: true } } } },
      _count: { select: { participants: true } },
    },
  });
  if (!contest) throw notFound("Contest not found");
  const now = new Date();
  const status = statusOf(contest, now);
  const isAdmin = req.auth?.role === Role.ADMIN;
  const registered = req.auth
    ? !!(await prisma.contestParticipant.findUnique({ where: { contestId_userId: { contestId: contest.id, userId: req.auth.id } } }))
    : false;

  // Problems stay secret until the contest starts (admins excepted).
  const showProblems = isAdmin || status !== "UPCOMING";
  let myResults: Record<string, { solved: boolean; wrongAttempts: number }> = {};
  if (req.auth && showProblems) {
    const rs = await prisma.contestProblemResult.findMany({ where: { contestId: contest.id, userId: req.auth.id } });
    myResults = Object.fromEntries(rs.map((r) => [r.problemId, { solved: r.solved, wrongAttempts: r.wrongAttempts }]));
  }
  const { problems, _count, ...rest } = contest;
  ok(res, {
    ...rest,
    status, registered, serverTime: now, participantCount: _count.participants,
    problems: showProblems
      ? problems.map((p) => ({ ...p.problem, label: p.label, points: p.points, my: myResults[p.problem.id] ?? null }))
      : [],
    problemCount: problems.length,
  });
});

router.post("/", requireAdmin, async (req, res) => {
  const body = parse(createSchema, req.body);
  const found = await prisma.problem.count({ where: { id: { in: body.problems.map((p) => p.problemId) } } });
  if (found !== body.problems.length) throw badRequest("One or more problems do not exist");
  const { problems, ...data } = body;
  const contest = await prisma.contest.create({
    data: {
      ...data,
      createdById: req.auth!.id,
      problems: { create: problems.map((p, i) => ({ problemId: p.problemId, points: p.points, label: label(i), order: i })) },
    },
  });
  ok(res, contest, "Contest created", 201);
});

router.put("/:id", requireAdmin, async (req, res) => {
  const id = String(req.params.id);
  const body = parse(createSchema, req.body);
  const existing = await prisma.contest.findUnique({ where: { id } });
  if (!existing) throw notFound("Contest not found");
  const { problems, ...data } = body;
  const contest = await prisma.$transaction(async (tx) => {
    await tx.contestProblem.deleteMany({ where: { contestId: id } });
    await tx.contestProblem.createMany({ data: problems.map((p, i) => ({ contestId: id, problemId: p.problemId, points: p.points, label: label(i), order: i })) });
    // Results for problems that were removed no longer count.
    await tx.contestProblemResult.deleteMany({ where: { contestId: id, problemId: { notIn: problems.map((p) => p.problemId) } } });
    return tx.contest.update({ where: { id }, data });
  });
  await rebuildContestLeaderboard(id);
  ok(res, contest, "Contest updated");
});

router.delete("/:id", requireAdmin, async (req, res) => {
  const id = String(req.params.id);
  await prisma.contest.delete({ where: { id } });
  await clearContestLeaderboard(id);
  ok(res, null, "Contest deleted");
});

router.post("/:id/register", requireAuth, async (req, res) => {
  const contest = await prisma.contest.findUnique({ where: { id: String(req.params.id) } });
  if (!contest) throw notFound("Contest not found");
  if (statusOf(contest) === "ENDED") throw badRequest("This contest has ended");
  if (req.auth!.role === Role.ADMIN) throw forbidden("Faculty accounts cannot take part in contests");
  await prisma.contestParticipant.upsert({
    where: { contestId_userId: { contestId: contest.id, userId: req.auth!.id } },
    create: { contestId: contest.id, userId: req.auth!.id },
    update: {},
  });
  await ensureContestParticipant(contest.id, req.auth!.id);
  ok(res, { registered: true }, "Registered for the contest");
});

router.delete("/:id/register", requireAuth, async (req, res) => {
  const contest = await prisma.contest.findUnique({ where: { id: String(req.params.id) } });
  if (!contest) throw notFound("Contest not found");
  if (statusOf(contest) !== "UPCOMING") throw badRequest("You can only unregister before the contest starts");
  await prisma.contestParticipant.deleteMany({ where: { contestId: contest.id, userId: req.auth!.id } });
  await rebuildContestLeaderboard(contest.id);
  ok(res, { registered: false }, "Unregistered");
});

router.get("/:id/leaderboard", optionalAuth, async (req, res) => {
  const { page, limit } = pageParams(req.query, 50, 200);
  const contest = await prisma.contest.findUnique({ where: { id: String(req.params.id) }, select: { id: true, startTime: true, endTime: true } });
  if (!contest) throw notFound("Contest not found");
  const board = await getContestLeaderboard(contest.id, page, limit);
  ok(res, { ...board, status: statusOf(contest) });
});

router.get("/:id/participants", requireAdmin, async (req, res) => {
  const rows = await prisma.contestParticipant.findMany({
    where: { contestId: String(req.params.id) },
    include: { user: { select: { id: true, name: true, email: true, rollNumber: true, batch: true } } },
    orderBy: { joinedAt: "asc" },
  });
  ok(res, rows);
});

/** After a contest, move its problems into the public practice set. */
router.post("/:id/publish-problems", requireAdmin, async (req, res) => {
  const contest = await prisma.contest.findUnique({ where: { id: String(req.params.id) }, include: { problems: true } });
  if (!contest) throw notFound("Contest not found");
  if (statusOf(contest) !== "ENDED") throw badRequest("Publish problems after the contest ends");
  await prisma.problem.updateMany({ where: { id: { in: contest.problems.map((p) => p.problemId) } }, data: { isPublished: true } });
  await rebuildPracticeLeaderboard();
  ok(res, null, "Contest problems are now available for practice");
});

export default router;
