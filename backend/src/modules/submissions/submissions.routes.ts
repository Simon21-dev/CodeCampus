import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { Prisma, Role } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { badRequest, forbidden, notFound, ok, pageParams } from "../../lib/http";
import { parse } from "../../middlewares/validate";
import { requireAuth } from "../../middlewares/auth";
import { LANGUAGE_IDS } from "../../config/languages";
import { createRun, createSubmission, getRun } from "../judge/judge.service";
import { assertCanView } from "../problems/problems.service";
import { activeExam, assertExamAccess } from "../proctor/proctor.service";

const router = Router();

const MAX_CODE = 64 * 1024;
const submitSchema = z.object({
  problemId: z.string().min(1),
  language: z.enum(LANGUAGE_IDS),
  code: z.string().min(1, "Code is empty").max(MAX_CODE, "Code is larger than 64 KB"),
  contestId: z.string().optional().nullable(),
});
const runSchema = z.object({
  problemId: z.string().optional(),
  language: z.enum(LANGUAGE_IDS),
  code: z.string().min(1, "Code is empty").max(MAX_CODE, "Code is larger than 64 KB"),
  customInput: z.string().max(256 * 1024).optional().nullable(),
});

// Execution is the expensive path: throttle per user, not per IP (a lab shares one IP).
const judgeLimiter = rateLimit({
  windowMs: 60_000, limit: 12, standardHeaders: true, legacyHeaders: false,
  keyGenerator: (req) => req.auth?.id ?? "anon",
  message: { Success: false, Message: "Too many runs/submissions. Wait a minute and try again.", Data: null, Errors: { code: "RATE_LIMITED" } },
});

const listSelect = {
  id: true, problemId: true, contestId: true, language: true, verdict: true, passedCount: true, totalCount: true,
  score: true, runtimeMs: true, memoryKb: true, createdAt: true,
  problem: { select: { title: true, slug: true } },
} satisfies Prisma.SubmissionSelect;

router.post("/", requireAuth, judgeLimiter, async (req, res) => {
  const body = parse(submitSchema, req.body);
  const problem = await prisma.problem.findUnique({ where: { id: body.problemId }, select: { id: true, isPublished: true } });
  if (!problem) throw notFound("Problem not found");

  await assertExamAccess(req.auth, problem.id);

  // A problem from a contest the student is taking counts for that contest wherever it is sent
  // from; otherwise answers could be tried without the wrong-attempt penalty.
  if (!body.contestId && req.auth!.role === Role.STUDENT) {
    const now = new Date();
    const running = await prisma.contestProblem.findFirst({
      where: { problemId: problem.id, contest: { startTime: { lte: now }, endTime: { gte: now }, participants: { some: { userId: req.auth!.id } } } },
      select: { contestId: true },
    });
    body.contestId = running?.contestId;
  }

  if (body.contestId) {
    const now = new Date();
    const contest = await prisma.contest.findUnique({
      where: { id: body.contestId },
      include: { problems: { where: { problemId: problem.id } }, participants: { where: { userId: req.auth!.id } } },
    });
    if (!contest) throw notFound("Contest not found");
    if (now < contest.startTime) throw badRequest("The contest has not started yet");
    if (now > contest.endTime) throw badRequest("The contest is over. Submit from the practice page instead.");
    if (!contest.problems.length) throw badRequest("This problem is not part of the contest");
    if (!contest.participants.length) throw forbidden("Register for the contest before submitting");
  } else {
    await assertCanView(problem, req.auth);
  }

  const sub = await createSubmission({ userId: req.auth!.id, problemId: problem.id, contestId: body.contestId, language: body.language, code: body.code });
  ok(res, { id: sub.id, verdict: sub.verdict }, "Submission queued", 202);
});

router.post("/run", requireAuth, judgeLimiter, async (req, res) => {
  const body = parse(runSchema, req.body);
  if (body.problemId) {
    const problem = await prisma.problem.findUnique({ where: { id: body.problemId }, select: { id: true, isPublished: true } });
    if (!problem) throw notFound("Problem not found");
    await assertCanView(problem, req.auth);
  }
  await assertExamAccess(req.auth, body.problemId ?? null);
  const run = await createRun({ userId: req.auth!.id, ...body });
  ok(res, run, "Run queued", 202);
});

router.get("/runs/:id", requireAuth, async (req, res) => {
  const run = await getRun(String(req.params.id), req.auth!.id);
  if (!run) throw notFound("Run not found or expired");
  ok(res, { id: run.id, status: run.status, language: run.language, result: run.result });
});

/** Current user's submissions (optionally for one problem / contest). */
router.get("/", requireAuth, async (req, res) => {
  const { page, limit, skip } = pageParams(req.query);
  const where: Prisma.SubmissionWhereInput = {
    userId: req.auth!.id,
    ...(req.query.problemId ? { problemId: String(req.query.problemId) } : {}),
    ...(req.query.contestId ? { contestId: String(req.query.contestId) } : {}),
  };
  const exam = req.auth!.role === Role.STUDENT ? await activeExam(req.auth!.id) : null;
  if (exam) where.contestId = exam.contestId; // old solutions stay closed during an exam
  const [rows, total] = await Promise.all([
    prisma.submission.findMany({ where, select: listSelect, orderBy: { createdAt: "desc" }, skip, take: limit }),
    prisma.submission.count({ where }),
  ]);
  ok(res, { rows, total, page, limit });
});

/** All submissions — faculty review dashboard. */
router.get("/all", requireAuth, async (req, res) => {
  if (req.auth!.role !== Role.ADMIN) throw forbidden();
  const { page, limit, skip } = pageParams(req.query);
  const where: Prisma.SubmissionWhereInput = {
    ...(req.query.problemId ? { problemId: String(req.query.problemId) } : {}),
    ...(req.query.contestId ? { contestId: String(req.query.contestId) } : {}),
    ...(req.query.userId ? { userId: String(req.query.userId) } : {}),
    ...(req.query.verdict ? { verdict: String(req.query.verdict) as never } : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.submission.findMany({
      where, orderBy: { createdAt: "desc" }, skip, take: limit,
      select: { ...listSelect, user: { select: { id: true, name: true, email: true, rollNumber: true } } },
    }),
    prisma.submission.count({ where }),
  ]);
  ok(res, { rows, total, page, limit });
});

/** One submission with code and per-test results. Owner or faculty only. */
router.get("/:id", requireAuth, async (req, res) => {
  const sub = await prisma.submission.findUnique({
    where: { id: String(req.params.id) },
    include: { problem: { select: { title: true, slug: true } }, user: { select: { name: true } } },
  });
  if (!sub) throw notFound("Submission not found");
  if (sub.userId !== req.auth!.id && req.auth!.role !== Role.ADMIN) throw notFound("Submission not found");
  if (req.auth!.role === Role.STUDENT) {
    const exam = await activeExam(req.auth!.id);
    if (exam && sub.contestId !== exam.contestId) throw forbidden("Older submissions are closed during an exam");
  }
  ok(res, sub);
});

export default router;
