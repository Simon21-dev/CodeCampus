import { DEFAULT_STARTER } from "../../config/languages";
import { prisma } from "../../lib/prisma";
import { MIN_FINGERPRINTS, family, fingerprint, similarity } from "./similarity";

/** Compares every student's final program with every other's, problem by problem. */
export async function contestSimilarity(contestId: string, threshold: number) {
  const [subs, problems] = await Promise.all([
    prisma.submission.findMany({
      where: { contestId, verdict: { notIn: ["PENDING", "RUNNING", "INTERNAL_ERROR"] }, user: { role: "STUDENT" } },
      orderBy: { createdAt: "asc" },
      select: { id: true, userId: true, problemId: true, language: true, code: true, verdict: true, createdAt: true,
        user: { select: { id: true, name: true, rollNumber: true, batch: true } } },
    }),
    prisma.contestProblem.findMany({ where: { contestId }, orderBy: { order: "asc" }, include: { problem: { select: { title: true, starterCode: true } } } }),
  ]);

  // Each student's latest accepted program, or their latest attempt if none was accepted.
  const final = new Map<string, (typeof subs)[number]>();
  for (const s of subs) {
    const key = `${s.problemId}:${s.userId}`;
    if (s.verdict === "ACCEPTED" || final.get(key)?.verdict !== "ACCEPTED") final.set(key, s);
  }

  const pairs = [];
  let compared = 0;
  for (const cp of problems) {
    const starters = { ...DEFAULT_STARTER, ...((cp.problem.starterCode as Record<string, string> | null) ?? {}) } as Record<string, string>;
    const entries = [...final.values()].filter((s) => s.problemId === cp.problemId).map((sub) => {
      const fp = fingerprint(sub.code, sub.language);
      for (const h of fingerprint(starters[sub.language] ?? "", sub.language)) fp.delete(h); // everyone shares the template
      return { sub, fp };
    }).filter((e) => e.fp.size >= MIN_FINGERPRINTS);

    for (let i = 0; i < entries.length; i++) {
      for (let j = i + 1; j < entries.length; j++) {
        const [a, b] = [entries[i], entries[j]];
        if (family(a.sub.language) !== family(b.sub.language)) continue;
        compared++;
        const score = similarity(a.fp, b.fp);
        if (score >= threshold) {
          const side = ({ id, language, verdict, createdAt, user }: typeof a.sub) => ({ submissionId: id, language, verdict, createdAt, user });
          pairs.push({ label: cp.label, title: cp.problem.title, score, a: side(a.sub), b: side(b.sub) });
        }
      }
      if (i % 25 === 0) await new Promise((r) => setImmediate(r)); // keep the API responsive for big classes
    }
  }
  pairs.sort((x, y) => y.score - x.score);
  return { threshold, compared, programs: final.size, pairs: pairs.slice(0, 200) };
}
