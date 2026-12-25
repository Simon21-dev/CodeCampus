/**
 * Per-problem discussion chat.
 * Writes go through REST (validated, persisted, rate-limited); Socket.IO only pushes the
 * new/edited/deleted message to everyone viewing the problem (room "problem:<id>").
 * Chat is locked while the problem is part of a running contest, to prevent sharing answers.
 */
import { Router } from "express";
import { z } from "zod";
import { Role } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { redis } from "../../lib/redis";
import { AppError, forbidden, notFound, ok } from "../../lib/http";
import { parse } from "../../middlewares/validate";
import { optionalAuth, requireAuth } from "../../middlewares/auth";
import { emitToRoom } from "../../lib/realtime";
import { assertNotInExam } from "../proctor/proctor.service";
import { assertCanView, runningContestFor } from "../problems/problems.service";

const router = Router();
// Chat is closed on every device while the student sits a secure exam.
router.use(optionalAuth, async (req, _res, next) => { await assertNotInExam(req.auth); next(); });
const messageSchema = z.object({
  content: z.string().trim().min(1, "Message is empty").max(2000, "Message is too long (2000 characters max)"),
  parentId: z.string().optional().nullable(),
});
const author = { select: { id: true, name: true, role: true, avatarUrl: true } } as const;

async function loadProblem(problemId: string, auth?: Parameters<typeof assertCanView>[1]) {
  const problem = await prisma.problem.findUnique({ where: { id: problemId }, select: { id: true, isPublished: true } });
  if (!problem) throw notFound("Problem not found");
  await assertCanView(problem, auth);
  return problem;
}

async function throttle(userId: string) {
  const key = `chat:rl:${userId}`;
  const n = await redis.incr(key);
  if (n === 1) await redis.expire(key, 10);
  if (n > 8) throw new AppError("You're sending messages too quickly", 429, "RATE_LIMITED");
}

const shape = (m: { deletedAt: Date | null; content: string } & Record<string, unknown>) =>
  m.deletedAt ? { ...m, content: "" } : m;

router.get("/problems/:problemId/messages", optionalAuth, async (req, res) => {
  const problem = await loadProblem(String(req.params.problemId), req.auth);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
  const before = req.query.before ? new Date(String(req.query.before)) : undefined;
  const rows = await prisma.discussionMessage.findMany({
    where: { problemId: problem.id, ...(before ? { createdAt: { lt: before } } : {}) },
    include: { user: author },
    orderBy: { createdAt: "desc" },
    take: limit,
  });
  const lock = await runningContestFor(problem.id);
  ok(res, {
    rows: rows.reverse().map(shape),
    hasMore: rows.length === limit,
    locked: lock && req.auth?.role !== Role.ADMIN ? { reason: `Discussion is paused during "${lock.contest.title}"`, until: lock.contest.endTime } : null,
  });
});

router.post("/problems/:problemId/messages", requireAuth, async (req, res) => {
  const problem = await loadProblem(String(req.params.problemId), req.auth);
  const body = parse(messageSchema, req.body);
  if (req.auth!.role !== Role.ADMIN && (await runningContestFor(problem.id))) {
    throw forbidden("Discussion is paused while this problem is in a running contest");
  }
  await throttle(req.auth!.id);
  if (body.parentId) {
    const parent = await prisma.discussionMessage.findFirst({ where: { id: body.parentId, problemId: problem.id } });
    if (!parent) throw notFound("The message you replied to no longer exists");
  }
  const msg = await prisma.discussionMessage.create({
    data: { problemId: problem.id, userId: req.auth!.id, content: body.content, parentId: body.parentId ?? null },
    include: { user: author },
  });
  emitToRoom(`problem:${problem.id}`, "discussion:new", msg);
  ok(res, msg, "Message posted", 201);
});

router.patch("/messages/:id", requireAuth, async (req, res) => {
  const { content } = parse(messageSchema.pick({ content: true }), req.body);
  const msg = await prisma.discussionMessage.findUnique({ where: { id: String(req.params.id) } });
  if (!msg || msg.deletedAt) throw notFound("Message not found");
  if (msg.userId !== req.auth!.id) throw forbidden("You can only edit your own messages");
  if (req.auth!.role !== Role.ADMIN && (await runningContestFor(msg.problemId))) {
    throw forbidden("Discussion is paused while this problem is in a running contest");
  }
  const updated = await prisma.discussionMessage.update({ where: { id: msg.id }, data: { content, editedAt: new Date() }, include: { user: author } });
  emitToRoom(`problem:${msg.problemId}`, "discussion:update", updated);
  ok(res, updated, "Message edited");
});

/** Authors delete their own messages; faculty can moderate any message. */
router.delete("/messages/:id", requireAuth, async (req, res) => {
  const msg = await prisma.discussionMessage.findUnique({ where: { id: String(req.params.id) } });
  if (!msg || msg.deletedAt) throw notFound("Message not found");
  if (msg.userId !== req.auth!.id && req.auth!.role !== Role.ADMIN) throw forbidden();
  const updated = await prisma.discussionMessage.update({ where: { id: msg.id }, data: { deletedAt: new Date() }, include: { user: author } });
  emitToRoom(`problem:${msg.problemId}`, "discussion:update", shape(updated));
  ok(res, null, "Message deleted");
});

export default router;
