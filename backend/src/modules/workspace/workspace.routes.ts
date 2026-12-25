/**
 * Workspace: a personal coding playground. Students write programs in any supported
 * language, run them against their own stdin in the Docker sandbox (via /submissions/run
 * without a problem), and save snippets to come back to.
 */
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../lib/prisma";
import { badRequest, notFound, ok } from "../../lib/http";
import { parse } from "../../middlewares/validate";
import { requireAuth } from "../../middlewares/auth";
import { assertNotInExam } from "../proctor/proctor.service";
import { LANGUAGE_IDS } from "../../config/languages";

const router = Router();
const MAX_SNIPPETS = 100;
const snippetSchema = z.object({
  title: z.string().trim().min(1).max(100),
  language: z.enum(LANGUAGE_IDS),
  code: z.string().max(64 * 1024),
  stdin: z.string().max(64 * 1024).default(""),
});

router.use(requireAuth);
// Saved snippets are notes: closed while the student sits a secure exam.
router.use(async (req, _res, next) => { await assertNotInExam(req.auth); next(); });

router.get("/snippets", async (req, res) => {
  const rows = await prisma.snippet.findMany({
    where: { userId: req.auth!.id }, orderBy: { updatedAt: "desc" },
    select: { id: true, title: true, language: true, updatedAt: true },
  });
  ok(res, rows);
});

router.get("/snippets/:id", async (req, res) => {
  const s = await prisma.snippet.findFirst({ where: { id: String(req.params.id), userId: req.auth!.id } });
  if (!s) throw notFound("Snippet not found");
  ok(res, s);
});

router.post("/snippets", async (req, res) => {
  const body = parse(snippetSchema, req.body);
  if ((await prisma.snippet.count({ where: { userId: req.auth!.id } })) >= MAX_SNIPPETS) {
    throw badRequest(`You can keep up to ${MAX_SNIPPETS} snippets. Delete some first.`);
  }
  ok(res, await prisma.snippet.create({ data: { ...body, userId: req.auth!.id } }), "Snippet saved", 201);
});

router.put("/snippets/:id", async (req, res) => {
  const body = parse(snippetSchema, req.body);
  const r = await prisma.snippet.updateMany({ where: { id: String(req.params.id), userId: req.auth!.id }, data: body });
  if (!r.count) throw notFound("Snippet not found");
  ok(res, await prisma.snippet.findUnique({ where: { id: String(req.params.id) } }), "Snippet saved");
});

router.delete("/snippets/:id", async (req, res) => {
  const r = await prisma.snippet.deleteMany({ where: { id: String(req.params.id), userId: req.auth!.id } });
  if (!r.count) throw notFound("Snippet not found");
  ok(res, null, "Snippet deleted");
});

export default router;
