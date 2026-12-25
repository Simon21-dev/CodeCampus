import { Router } from "express";
import { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { ok, pageParams, notFound } from "../../lib/http";
import { parse } from "../../middlewares/validate";
import { optionalAuth, requireAdmin } from "../../middlewares/auth";
import { createProblemSchema, listQuerySchema, updateProblemSchema } from "./problems.schema";
import * as svc from "./problems.service";
import { rebuildPracticeLeaderboard } from "../leaderboard/leaderboard.service";
import { DEFAULT_STARTER, LANGUAGES, LANGUAGE_IDS } from "../../config/languages";
import { z } from "zod";
import { createRun } from "../judge/judge.service";
import { assertExamAccess } from "../proctor/proctor.service";

const router = Router();

router.get("/languages", (_req, res) => ok(res, LANGUAGES.map((l) => ({ ...l, starter: DEFAULT_STARTER[l.id] }))));

router.get("/", optionalAuth, async (req, res) => {
  const q = parse(listQuerySchema, req.query);
  const { page, limit, skip } = pageParams(req.query);
  const includeDrafts = q.includeDrafts === "true" && req.auth?.role === "ADMIN";
  const data = await svc.list({ ...q, includeDrafts, skip, limit, userId: req.auth?.id });
  ok(res, { ...data, page, limit });
});

router.get("/meta/tags", async (_req, res) => {
  const rows = await prisma.problem.findMany({ where: { isPublished: true }, select: { tags: true, topic: true } });
  const tags = [...new Set(rows.flatMap((r) => r.tags))].sort();
  const topics = [...new Set(rows.map((r) => r.topic))].sort();
  ok(res, { tags, topics });
});

/**
 * Faculty tool: execute a reference solution on a list of inputs (in the sandbox) and return a
 * run id. The UI polls it and fills in each test case's expected output.
 */
router.post("/tools/generate-outputs", requireAdmin, async (req, res) => {
  const body = parse(z.object({
    language: z.enum(LANGUAGE_IDS),
    code: z.string().min(1).max(64 * 1024),
    inputs: z.array(z.string().max(1_000_000)).min(1).max(100),
    timeLimitMs: z.number().int().min(250).max(10_000).default(2000),
  }), req.body);
  const run = await createRun({ userId: req.auth!.id, language: body.language, code: body.code, generatorInputs: body.inputs, timeLimitMs: body.timeLimitMs });
  ok(res, run, "Generating outputs", 202);
});

router.get("/:slug", optionalAuth, async (req, res) => {
  const problem = await svc.getStudentView(String(req.params.slug), req.auth);
  await assertExamAccess(req.auth, problem.id);
  ok(res, problem);
});

/** Full problem including hidden test cases — faculty only. */
router.get("/:id/full", requireAdmin, async (req, res) => {
  const problem = await prisma.problem.findUnique({
    where: { id: String(req.params.id) },
    include: { testCases: { orderBy: [{ isHidden: "asc" }, { order: "asc" }] } },
  });
  if (!problem) throw notFound("Problem not found");
  ok(res, problem);
});

router.post("/", requireAdmin, async (req, res) => {
  const body = parse(createProblemSchema, req.body);
  const { testCases, starterCode, ...rest } = body;
  const problem = await prisma.problem.create({
    data: {
      ...rest,
      slug: await svc.uniqueSlug(body.title, body.slug),
      starterCode: starterCode ?? Prisma.JsonNull,
      createdById: req.auth!.id,
      testCases: { create: testCases.map((t, i) => ({ ...t, order: i })) },
    },
  });
  ok(res, problem, "Problem created", 201);
});

router.put("/:id", requireAdmin, async (req, res) => {
  const id = String(req.params.id);
  const body = parse(updateProblemSchema, req.body);
  const before = await prisma.problem.findUnique({ where: { id } });
  if (!before) throw notFound("Problem not found");
  const { testCases, starterCode, ...rest } = body;
  const problem = await prisma.$transaction(async (tx) => {
    if (testCases) {
      await tx.testCase.deleteMany({ where: { problemId: id } });
      await tx.testCase.createMany({ data: testCases.map((t, i) => ({ ...t, problemId: id, order: i })) });
    }
    return tx.problem.update({
      where: { id },
      data: {
        ...rest,
        ...(body.slug ? { slug: await svc.uniqueSlug(body.title ?? before.title, body.slug, id) } : {}),
        ...(starterCode !== undefined ? { starterCode: starterCode ?? Prisma.JsonNull } : {}),
      },
    });
  });
  if (body.isPublished !== undefined && body.isPublished !== before.isPublished) await rebuildPracticeLeaderboard();
  ok(res, problem, "Problem updated");
});

router.patch("/:id/publish", requireAdmin, async (req, res) => {
  const isPublished = Boolean(req.body?.isPublished);
  const problem = await prisma.problem.update({ where: { id: String(req.params.id) }, data: { isPublished } });
  await rebuildPracticeLeaderboard();
  ok(res, problem, isPublished ? "Problem published" : "Problem unpublished");
});

router.delete("/:id", requireAdmin, async (req, res) => {
  await prisma.problem.delete({ where: { id: String(req.params.id) } });
  await rebuildPracticeLeaderboard();
  ok(res, null, "Problem deleted");
});

export default router;
