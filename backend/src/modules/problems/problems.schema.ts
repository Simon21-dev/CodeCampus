import { z } from "zod";
import { LANGUAGE_IDS } from "../../config/languages";

const MAX_CASE_BYTES = 1_000_000;

const testCase = z.object({
  input: z.string().max(MAX_CASE_BYTES, "Test input too large (max 1 MB)"),
  expectedOutput: z.string().max(MAX_CASE_BYTES, "Expected output too large (max 1 MB)"),
  isHidden: z.boolean().default(true),
  explanation: z.string().max(2000).optional().nullable(),
});

const base = z.object({
  title: z.string().trim().min(3).max(150),
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug may contain lowercase letters, digits and dashes").max(120).optional(),
  statement: z.string().min(10, "Statement is too short"),
  inputFormat: z.string().default(""),
  outputFormat: z.string().default(""),
  constraints: z.string().default(""),
  topic: z.string().trim().min(1).max(60).default("General"),
  tags: z.array(z.string().trim().min(1).max(40)).max(15).default([]),
  timeLimitMs: z.number().int().min(250).max(10_000).default(2000),
  memoryLimitMb: z.number().int().min(32).max(1024).default(256),
  languages: z.array(z.enum(LANGUAGE_IDS)).default([]),
  starterCode: z.record(z.enum(LANGUAGE_IDS), z.string().max(20_000)).optional().nullable(),
  isPublished: z.boolean().default(false),
  checkerType: z.enum(["EXACT", "DECIMAL", "MULTIPLE", "CUSTOM"]).default("EXACT"),
  checkerTolerance: z.number().positive().max(1).default(0.000001),
  checkerLanguage: z.enum(LANGUAGE_IDS).nullable().optional(),
  checkerCode: z.string().max(64 * 1024).nullable().optional(),
  testCases: z.array(testCase).min(2).max(100),
});

/**
 * LeetCode-style rule set: 1–5 visible sample cases shown to students and at least one
 * hidden case that only the judge sees.
 */
const checkCases = (cases: Array<{ isHidden: boolean }> | undefined, ctx: z.RefinementCtx) => {
  if (!cases) return;
  const visible = cases.filter((c) => !c.isHidden).length;
  const hidden = cases.length - visible;
  if (visible < 1) ctx.addIssue({ code: "custom", path: ["testCases"], message: "Add at least one visible sample test case" });
  if (visible > 5) ctx.addIssue({ code: "custom", path: ["testCases"], message: "At most 5 test cases can be visible; mark the rest hidden" });
  if (hidden < 1) ctx.addIssue({ code: "custom", path: ["testCases"], message: "Add at least one hidden test case" });
};

const checkChecker = (v: { checkerType?: string; checkerLanguage?: string | null; checkerCode?: string | null }, ctx: z.RefinementCtx) => {
  if (v.checkerType === "CUSTOM" && (!v.checkerLanguage || !v.checkerCode?.trim())) {
    ctx.addIssue({ code: "custom", path: ["checkerCode"], message: "Write the checker program and choose its language" });
  }
};

export const createProblemSchema = base.superRefine((v, ctx) => { checkCases(v.testCases, ctx); checkChecker(v, ctx); });
export const updateProblemSchema = base.partial().superRefine((v, ctx) => { checkCases(v.testCases, ctx); checkChecker(v, ctx); });

export const listQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  tag: z.string().trim().max(40).optional(),
  topic: z.string().trim().max(60).optional(),
  status: z.enum(["solved", "unsolved"]).optional(),
  includeDrafts: z.enum(["true", "false"]).optional(),
});
