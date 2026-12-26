import { Router } from "express";
import { z } from "zod";
import { Contest, Prisma, Role } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { localTime, sendWorkbook } from "../../lib/excel";
import { contestSimilarity } from "../plagiarism/plagiarism.service";
import { EVENTS, examState, secureAppConfigured } from "../proctor/proctor.service";
import type { AuthUser } from "../../middlewares/auth";
import { badRequest, forbidden, notFound, ok, pageParams } from "../../lib/http";
import { parse } from "../../middlewares/validate";
import { optionalAuth, requireAdmin, requireAuth } from "../../middlewares/auth";
import {
  clearContestLeaderboard, ensureContestParticipant, getContestLeaderboard,
  rebuildContestLeaderboard, rebuildPracticeLeaderboard, rescoreContest,
} from "../leaderboard/leaderboard.service";

const router = Router();

const contestBody = z.object({
  title: z.string().trim().min(3).max(150),
  description: z.string().max(20_000).default(""),
  rules: z.string().max(20_000).default(""),
  startTime: z.coerce.date(),
  endTime: z.coerce.date(),
  penaltyMinutes: z.number().int().min(0).max(120).default(10),
  batches: z.array(z.string().trim().min(1).max(40)).max(30).default([]).transform((b) => [...new Set(b)]),
  secureMode: z.boolean().default(false),
  requirePhone: z.boolean().default(true),
  maxViolations: z.number().int().min(1).max(50).default(3),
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

/** Contests this person may see: open to all, for their batch, or already joined. */
async function visibleTo(auth?: AuthUser): Promise<Prisma.ContestWhereInput> {
  if (auth?.role === Role.ADMIN) return {};
  const me = auth ? await prisma.user.findUnique({ where: { id: auth.id }, select: { batch: true } }) : null;
  return { OR: [
    { batches: { isEmpty: true } },
    ...(me?.batch ? [{ batches: { has: me.batch } }] : []),
    ...(auth ? [{ participants: { some: { userId: auth.id } } }] : []),
  ] };
}

async function loadVisible(id: string, auth?: AuthUser): Promise<Contest> {
  const contest = await prisma.contest.findFirst({ where: { AND: [{ id }, await visibleTo(auth)] } });
  if (!contest) throw notFound("Contest not found");
  return contest;
}

router.get("/", optionalAuth, async (req, res) => {
  const { page, limit, skip } = pageParams(req.query, 20);
  const now = new Date();
  const status = String(req.query.status ?? "").toUpperCase();
  const byStatus: Prisma.ContestWhereInput =
    status === "UPCOMING" ? { startTime: { gt: now } }
    : status === "RUNNING" ? { startTime: { lte: now }, endTime: { gte: now } }
    : status === "ENDED" ? { endTime: { lt: now } } : {};
  const where: Prisma.ContestWhereInput = { AND: [byStatus, await visibleTo(req.auth)] };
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
  await loadVisible(String(req.params.id), req.auth);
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
  const sitting = req.auth && contest.secureMode
    ? await prisma.examSession.findUnique({ where: { contestId_userId: { contestId: contest.id, userId: req.auth.id } }, select: { endedAt: true } })
    : null;
  const { problems, _count, createdById, ...rest } = contest;
  ok(res, {
    ...rest,
    ...(isAdmin ? { createdById } : {}),
    status, registered, examFinished: !!sitting?.endedAt, serverTime: now, participantCount: _count.participants,
    problems: showProblems
      ? problems.map((p) => ({ ...p.problem, label: p.label, points: p.points, my: myResults[p.problem.id] ?? null }))
      : [],
    problemCount: problems.length,
  });
});

function assertSecureReady(body: { secureMode: boolean }) {
  if (body.secureMode && !secureAppConfigured()) throw badRequest("Secure mode needs SECURE_APP_KEY to be set on the server first (see docs/SECURE-EXAMS.md)");
}

router.post("/", requireAdmin, async (req, res) => {
  const body = parse(createSchema, req.body);
  assertSecureReady(body);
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
  assertSecureReady(body);
  const existing = await prisma.contest.findUnique({ where: { id } });
  if (!existing) throw notFound("Contest not found");
  const { problems, ...data } = body;
  const contest = await prisma.$transaction(async (tx) => {
    await tx.contestProblem.deleteMany({ where: { contestId: id } });
    await tx.contestProblem.createMany({ data: problems.map((p, i) => ({ contestId: id, problemId: p.problemId, points: p.points, label: label(i), order: i })) });
    return tx.contest.update({ where: { id }, data });
  });
  await rescoreContest(id); // points, penalty or times may have changed
  ok(res, contest, "Contest updated");
});

router.delete("/:id", requireAdmin, async (req, res) => {
  const id = String(req.params.id);
  await prisma.contest.delete({ where: { id } });
  await clearContestLeaderboard(id);
  ok(res, null, "Contest deleted");
});

router.post("/:id/register", requireAuth, async (req, res) => {
  const contest = await loadVisible(String(req.params.id), req.auth);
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
  await prisma.examSession.deleteMany({ where: { contestId: contest.id, userId: req.auth!.id } }); // opened early, never sat
  await rebuildContestLeaderboard(contest.id);
  ok(res, { registered: false }, "Unregistered");
});

router.get("/:id/leaderboard", optionalAuth, async (req, res) => {
  const { page, limit } = pageParams(req.query, 50, 200);
  const contest = await loadVisible(String(req.params.id), req.auth);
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

/** Pairs of suspiciously similar programs. A lead for faculty to look at, not a verdict. */
router.get("/:id/similarity", requireAdmin, async (req, res) => {
  const threshold = Math.min(100, Math.max(20, Number(req.query.threshold) || 60));
  if (!(await prisma.contest.count({ where: { id: String(req.params.id) } }))) throw notFound("Contest not found");
  ok(res, await contestSimilarity(String(req.params.id), threshold));
});

/** Marks as an Excel file: one row per student, absentees of the chosen batches included. */
router.get("/:id/export", requireAdmin, async (req, res) => {
  const id = String(req.params.id);
  const batch = String(req.query.batch ?? "").trim();
  const contest = await prisma.contest.findUnique({
    where: { id },
    include: {
      problems: { orderBy: { order: "asc" }, include: { problem: { select: { title: true } } } },
      results: true,
      examSessions: { include: { events: { orderBy: { createdAt: "asc" } }, user: { select: { name: true, rollNumber: true } } } },
    },
  });
  if (!contest) throw notFound("Contest not found");
  const invited = batch ? [batch] : contest.batches;
  const users = await prisma.user.findMany({
    where: { role: "STUDENT", ...(batch ? { batch } : {}), OR: [{ participations: { some: { contestId: id } } }, ...(invited.length ? [{ batch: { in: invited } }] : [])] },
    select: { id: true, name: true, email: true, rollNumber: true, batch: true, participations: { where: { contestId: id } }, submissions: { where: { contestId: id }, select: { id: true }, take: 1 } },
  });
  const max = contest.problems.reduce((n, p) => n + p.points, 0);
  const scored = users.map((u) => {
    const results = contest.results.filter((r) => r.userId === u.id);
    const solved = results.filter((r) => r.solved);
    const exam = contest.examSessions.find((s) => s.userId === u.id);
    const attended = contest.secureMode ? !!exam : u.submissions.length > 0;
    return {
      u, results, attended, exam, joined: u.participations.length > 0,
      total: solved.reduce((n, r) => n + r.points, 0), penalty: solved.reduce((n, r) => n + r.penalty, 0),
    };
  }).sort((a, b) => b.total - a.total || a.penalty - b.penalty || (a.u.rollNumber ?? "").localeCompare(b.u.rollNumber ?? ""));

  let rank = 0;
  const rows = scored.map((s, i) => {
    const prev = scored[i - 1];
    if (!prev || prev.total !== s.total || prev.penalty !== s.penalty) rank = i + 1; // equal scores share a rank
    return {
      rank: s.attended ? rank : "", roll: s.u.rollNumber, name: s.u.name, email: s.u.email, batch: s.u.batch,
      status: s.attended ? "Present" : s.joined ? "Registered, absent" : "Absent",
      ...Object.fromEntries(contest.problems.map((p) => [`p${p.label}`, s.results.find((r) => r.problemId === p.problemId)?.points ?? 0])),
      total: s.total, percent: max ? Math.round((s.total / max) * 1000) / 10 : 0, penalty: s.penalty,
      ...(contest.secureMode ? {
        violations: s.exam?.events.filter((e) => e.violation).length ?? "", exam: s.exam ? examState({ ...s.exam, contest }) : "",
        started: localTime(s.exam?.startedAt), finished: localTime(s.exam?.endedAt), laptop: s.exam?.laptopDevice, phone: s.exam?.phoneDevice,
      } : {}),
    };
  });
  await sendWorkbook(res, `${contest.title}${batch ? `-${batch}` : ""}-marks`, [
    {
      name: "Marks", rows,
      columns: [
        { header: "Rank", key: "rank", width: 7 }, { header: "Roll no.", key: "roll" }, { header: "Name", key: "name", width: 24 }, { header: "E-mail", key: "email", width: 30 },
        { header: "Batch", key: "batch" }, { header: "Attendance", key: "status", width: 18 },
        ...contest.problems.map((p) => ({ header: `${p.label}: ${p.problem.title} (${p.points})`, key: `p${p.label}`, width: 20 })),
        { header: `Total (${max})`, key: "total" }, { header: "%", key: "percent", width: 8 }, { header: "Penalty (min)", key: "penalty" },
        ...(contest.secureMode ? [
          { header: "Violations", key: "violations" }, { header: "Exam state", key: "exam" }, { header: "Started", key: "started", width: 24 },
          { header: "Finished", key: "finished", width: 24 }, { header: "Laptop", key: "laptop", width: 34 }, { header: "Phone", key: "phone", width: 24 },
        ] : []),
      ],
    },
    ...(contest.secureMode ? [{
      name: "Exam log",
      columns: [
        { header: "Time", key: "time", width: 24 }, { header: "Roll no.", key: "roll" }, { header: "Name", key: "name", width: 24 }, { header: "Event", key: "type", width: 20 },
        { header: "Violation", key: "violation" }, { header: "From", key: "source" }, { header: "Detail", key: "detail", width: 40 },
      ],
      rows: contest.examSessions.flatMap((s) => s.events.map((e) => ({
        time: localTime(e.createdAt), roll: s.user.rollNumber, name: s.user.name, type: e.type in EVENTS ? e.type.replace(/_/g, " ").toLowerCase() : e.type,
        violation: e.violation ? "Yes" : "", source: e.source, detail: e.detail,
      }))),
    }] : []),
  ]);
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
