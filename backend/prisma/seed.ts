/**
 * Demo data: faculty + students, a practice problem set (visible + hidden tests), and contests.
 * Expected outputs are produced by reference solutions below, so they are always consistent.
 * Run: npm run seed   (safe to re-run — it skips anything that already exists)
 */
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

type Case = { input: string; hidden: boolean; explanation?: string };
type Seed = {
  slug: string; title: string; topic: string; tags: string[]; published: boolean;
  statement: string; inputFormat: string; outputFormat: string; constraints: string;
  solve: (input: string) => string; cases: Case[]; checkerType?: "DECIMAL"; checkerTolerance?: number;
};

// Deterministic PRNG so hidden tests are the same on every machine.
let s = 42;
const rnd = (lo: number, hi: number) => { s = (s * 1103515245 + 12345) % 2147483648; return lo + (s % (hi - lo + 1)); };
const arr = (n: number, lo: number, hi: number) => Array.from({ length: n }, () => rnd(lo, hi));

const problems: Seed[] = [
  {
    slug: "circle-area", title: "Area of a Circle", topic: "Basics", tags: ["math", "decimal"], published: true, checkerType: "DECIMAL", checkerTolerance: 0.0001,
    statement: "Given the radius **R** of a circle, print its area.\n\nAnswers within 0.0001 of the exact value are accepted, however many decimals you print.",
    inputFormat: "One number R.", outputFormat: "The area of the circle.", constraints: "0 ≤ R ≤ 1000",
    solve: (inp) => (Math.PI * Number(inp) ** 2).toFixed(6),
    cases: [
      { input: "1", hidden: false, explanation: "π × 1² = 3.14159…" },
      { input: "2.5", hidden: false },
      { input: "0", hidden: true },
      { input: "1000", hidden: true },
    ],
  },
  {
    slug: "sum-of-two-numbers", title: "Sum of Two Numbers", topic: "Basics", tags: ["math", "implementation"], published: true,
    statement: "Read two integers **A** and **B** and print their sum.\n\nThis is the warm-up problem — use it to check how input and output work on CodeCampus.",
    inputFormat: "A single line containing two integers A and B.",
    outputFormat: "Print A + B.",
    constraints: "-10^12 ≤ A, B ≤ 10^12",
    solve: (inp) => { const [a, b] = inp.trim().split(/\s+/).map(BigInt); return `${a + b}`; },
    cases: [
      { input: "2 3", hidden: false, explanation: "2 + 3 = 5" },
      { input: "-7 10", hidden: false },
      { input: "0 0", hidden: false },
      { input: "1000000000000 1000000000000", hidden: true },
      { input: "-999999999999 -1", hidden: true },
      { input: "123456789 987654321", hidden: true },
    ],
  },
  {
    slug: "reverse-words", title: "Reverse the Words", topic: "Strings", tags: ["strings"], published: true,
    statement: "Given a sentence, print the words in reverse order. Words are separated by one or more spaces; print them separated by a single space.",
    inputFormat: "One line containing the sentence (at least one word).",
    outputFormat: "The words in reverse order, separated by single spaces.",
    constraints: "1 ≤ length ≤ 10^5",
    solve: (inp) => inp.trim().split(/\s+/).reverse().join(" "),
    cases: [
      { input: "hello world", hidden: false, explanation: "Two words swapped." },
      { input: "Jorhat Engineering College", hidden: false },
      { input: "  a   good   example  ", hidden: false, explanation: "Extra spaces collapse to one." },
      { input: "single", hidden: false },
      { input: "the quick brown fox jumps over the lazy dog", hidden: true },
      { input: Array.from({ length: 2000 }, (_, i) => `w${i}`).join(" "), hidden: true },
      { input: "x  y", hidden: true },
    ],
  },
  {
    slug: "maximum-subarray-sum", title: "Maximum Subarray Sum", topic: "Dynamic Programming", tags: ["arrays", "kadane", "dp"], published: true,
    statement: "Given an array of **N** integers, find the largest possible sum of a non-empty contiguous subarray.",
    inputFormat: "The first line contains N. The second line contains N space-separated integers.",
    outputFormat: "Print the maximum subarray sum.",
    constraints: "1 ≤ N ≤ 2·10^5, -10^9 ≤ a_i ≤ 10^9 (use 64-bit integers)",
    solve: (inp) => {
      const t = inp.trim().split(/\s+/).map(Number); const a = t.slice(1, 1 + t[0]);
      let best = -Infinity, cur = 0; for (const x of a) { cur = Math.max(x, cur + x); best = Math.max(best, cur); } return String(best);
    },
    cases: [
      { input: "9\n-2 1 -3 4 -1 2 1 -5 4", hidden: false, explanation: "Subarray [4, -1, 2, 1] has sum 6." },
      { input: "1\n5", hidden: false },
      { input: "3\n-3 -1 -2", hidden: false, explanation: "All negative: pick the single largest element." },
      { input: "5\n1 2 3 4 5", hidden: false },
      { input: `8\n${arr(8, -20, 20).join(" ")}`, hidden: true },
      { input: `1000\n${arr(1000, -1000, 1000).join(" ")}`, hidden: true },
      { input: `200000\n${arr(200000, -1000000000, 1000000000).join(" ")}`, hidden: true },
      { input: `6\n1000000000 1000000000 1000000000 -1 1000000000 1000000000`, hidden: true },
    ],
  },
  {
    slug: "count-primes", title: "Count Primes", topic: "Math", tags: ["math", "sieve"], published: true,
    statement: "Count the prime numbers that are **less than or equal to** N.",
    inputFormat: "A single integer N.",
    outputFormat: "The number of primes ≤ N.",
    constraints: "0 ≤ N ≤ 5·10^6",
    solve: (inp) => {
      const n = Number(inp.trim()); if (n < 2) return "0";
      const sieve = new Uint8Array(n + 1); let c = 0;
      for (let i = 2; i <= n; i++) { if (!sieve[i]) { c++; for (let j = i * i; j <= n; j += i) sieve[j] = 1; } } return String(c);
    },
    cases: [
      { input: "10", hidden: false, explanation: "2, 3, 5, 7" },
      { input: "1", hidden: false },
      { input: "2", hidden: false },
      { input: "100", hidden: false },
      { input: "0", hidden: true },
      { input: "1000000", hidden: true },
      { input: "5000000", hidden: true },
    ],
  },
  {
    slug: "balanced-brackets", title: "Balanced Brackets", topic: "Stacks", tags: ["stack", "strings"], published: true,
    statement: "For each of T strings made of the characters `()[]{}`, print **YES** if the brackets are balanced and **NO** otherwise.",
    inputFormat: "The first line contains T. Each of the next T lines contains one string.",
    outputFormat: "T lines, each YES or NO.",
    constraints: "1 ≤ T ≤ 1000, total length ≤ 10^6",
    solve: (inp) => {
      const lines = inp.split("\n").map((l) => l.trim()); const t = Number(lines[0]); const out: string[] = [];
      const pair: Record<string, string> = { ")": "(", "]": "[", "}": "{" };
      for (let i = 1; i <= t; i++) {
        const st: string[] = []; let okk = true;
        for (const ch of lines[i] ?? "") { if ("([{".includes(ch)) st.push(ch); else if (st.pop() !== pair[ch]) { okk = false; break; } }
        out.push(okk && st.length === 0 ? "YES" : "NO");
      }
      return out.join("\n");
    },
    cases: [
      { input: "3\n()[]{}\n([)]\n{[]}", hidden: false },
      { input: "2\n((\n)(", hidden: false },
      { input: "1\n{[()()]}", hidden: false },
      { input: "4\n[\n]\n[]\n{}{}{}((()))", hidden: true },
      { input: `2\n${"(".repeat(50000)}${")".repeat(50000)}\n${"[".repeat(50000)}${")".repeat(50000)}`, hidden: true },
    ],
  },
  {
    slug: "first-occurrence", title: "First Occurrence (Binary Search)", topic: "Searching", tags: ["binary-search", "arrays"], published: true,
    statement: "You are given a **sorted** array of N integers and Q queries. For each query value x, print the 0-based index of the first occurrence of x, or -1 if x is not present.",
    inputFormat: "Line 1: N Q. Line 2: N sorted integers. Line 3: Q query values.",
    outputFormat: "Q space-separated answers on one line.",
    constraints: "1 ≤ N, Q ≤ 2·10^5",
    solve: (inp) => {
      const t = inp.trim().split(/\s+/).map(Number); const n = t[0], q = t[1];
      const a = t.slice(2, 2 + n), qs = t.slice(2 + n, 2 + n + q);
      return qs.map((x) => { let lo = 0, hi = n; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] < x) lo = m + 1; else hi = m; } return lo < n && a[lo] === x ? lo : -1; }).join(" ");
    },
    cases: [
      { input: "6 3\n1 2 2 2 5 9\n2 5 4", hidden: false, explanation: "2 first appears at index 1; 4 is missing." },
      { input: "1 2\n7\n7 8", hidden: false },
      { input: "5 1\n3 3 3 3 3\n3", hidden: false },
      { input: (() => { const a = arr(200000, 0, 100000).sort((x, y) => x - y); return `200000 200000\n${a.join(" ")}\n${arr(200000, 0, 100000).join(" ")}`; })(), hidden: true },
      { input: "4 4\n-5 -1 0 10\n-5 10 0 11", hidden: true },
    ],
  },
  // Contest-only problems (unpublished until the contest ends)
  {
    slug: "second-largest-distinct", title: "Second Largest Distinct", topic: "Arrays", tags: ["arrays"], published: false,
    statement: "Print the second largest **distinct** value in the array, or `-1` if it does not exist.",
    inputFormat: "N on the first line, N integers on the second.",
    outputFormat: "The second largest distinct value, or -1.",
    constraints: "1 ≤ N ≤ 10^5, |a_i| ≤ 10^9",
    solve: (inp) => {
      const t = inp.trim().split(/\s+/).map(Number); const d = [...new Set(t.slice(1, 1 + t[0]))].sort((a, b) => b - a);
      return String(d.length > 1 ? d[1] : -1);
    },
    cases: [
      { input: "5\n4 1 4 3 2", hidden: false },
      { input: "3\n7 7 7", hidden: false },
      { input: "2\n-1 -2", hidden: false },
      { input: `100000\n${arr(100000, -1000000000, 1000000000).join(" ")}`, hidden: true },
      { input: "1\n5", hidden: true },
    ],
  },
  {
    slug: "fibonacci-mod", title: "Fibonacci Modulo", topic: "Dynamic Programming", tags: ["dp", "math"], published: false,
    statement: "Print F(N) modulo 1 000 000 007, where F(0) = 0 and F(1) = 1.",
    inputFormat: "A single integer N.",
    outputFormat: "F(N) mod 1000000007.",
    constraints: "0 ≤ N ≤ 10^7",
    solve: (inp) => {
      const n = Number(inp.trim()); const M = 1000000007n; let a = 0n, b = 1n;
      for (let i = 0; i < n; i++) { const c = (a + b) % M; a = b; b = c; } return a.toString();
    },
    cases: [
      { input: "10", hidden: false },
      { input: "0", hidden: false },
      { input: "1", hidden: false },
      { input: "1000", hidden: true },
      { input: "10000000", hidden: true },
    ],
  },
];

async function main() {
  const hash = (p: string) => bcrypt.hash(p, 10);

  const admin = await prisma.user.upsert({
    where: { email: (process.env.ADMIN_EMAIL || "admin@codecampus.local").toLowerCase() },
    update: {},
    create: {
      email: (process.env.ADMIN_EMAIL || "admin@codecampus.local").toLowerCase(), name: "Faculty Admin", role: "ADMIN",
      passwordHash: await hash(process.env.ADMIN_PASSWORD || "Admin@12345"),
    },
  });

  const students = [
    { name: "Aarav Sharma", email: "student1@codecampus.local", rollNumber: "CSE/22/001", batch: "CSE-2022" },
    { name: "Priya Das", email: "student2@codecampus.local", rollNumber: "CSE/22/002", batch: "CSE-2022" },
    { name: "Rahul Gogoi", email: "student3@codecampus.local", rollNumber: "CSE/22/003", batch: "CSE-2022" },
  ];
  for (const st of students) {
    await prisma.user.upsert({ where: { email: st.email }, update: {}, create: { ...st, passwordHash: await hash("Student@123") } });
  }

  const ids: Record<string, string> = {};
  for (const p of problems) {
    const existing = await prisma.problem.findUnique({ where: { slug: p.slug } });
    if (existing) { ids[p.slug] = existing.id; continue; }
    const created = await prisma.problem.create({
      data: {
        slug: p.slug, title: p.title, topic: p.topic, tags: p.tags, isPublished: p.published,
        statement: p.statement, inputFormat: p.inputFormat, outputFormat: p.outputFormat, constraints: p.constraints,
        createdById: admin.id, languages: [], checkerType: p.checkerType, checkerTolerance: p.checkerTolerance,
        testCases: { create: p.cases.map((c, i) => ({ input: c.input + "\n", expectedOutput: p.solve(c.input) + "\n", isHidden: c.hidden, explanation: c.explanation, order: i })) },
      },
    });
    ids[p.slug] = created.id;
  }

  const now = Date.now();
  if (!(await prisma.contest.count())) {
    await prisma.contest.create({
      data: {
        title: "JEC Weekly Coding Contest #1",
        description: "Two problems, 48 hours. Solve as many as you can — faster solves and fewer wrong attempts rank higher.",
        rules: "- ICPC scoring: points for each accepted problem\n- Penalty: minutes from start to AC + 10 minutes per wrong attempt\n- Compilation errors are not penalised\n- Discussion for contest problems is paused until the contest ends",
        startTime: new Date(now - 60 * 60_000), endTime: new Date(now + 47 * 60 * 60_000), createdById: admin.id,
        problems: { create: [
          { problemId: ids["second-largest-distinct"], label: "A", points: 100, order: 0 },
          { problemId: ids["fibonacci-mod"], label: "B", points: 200, order: 1 },
        ] },
      },
    });
    await prisma.contest.create({
      data: {
        title: "Mid-Semester Lab Assessment",
        description: "Lab assessment for CSE-2022. Problems unlock when the assessment starts.",
        rules: "- Individual work only\n- Any supported language",
        secureMode: true, batches: ["CSE-2022"], startTime: new Date(now + 3 * 86_400_000), endTime: new Date(now + 3 * 86_400_000 + 3 * 3_600_000), createdById: admin.id,
        problems: { create: [
          { problemId: ids["maximum-subarray-sum"], label: "A", points: 100, order: 0 },
          { problemId: ids["balanced-brackets"], label: "B", points: 100, order: 1 },
        ] },
      },
    });
  }
  // Checked by title, so databases from before secure exams existed get the demo too.
  if (!(await prisma.contest.count({ where: { title: "Secure Exam Demo (CSE-2022)" } }))) {
    await prisma.contest.create({
      data: {
        title: "Secure Exam Demo (CSE-2022)",
        description: "Try the proctored exam: open it in the CodeCampus Secure app and link your phone.",
        rules: "- Laptop locked, phone linked for the whole exam\n- Leaving either screen is a violation; the exam locks after 3\n- No AI help, discussion or saved snippets",
        startTime: new Date(now - 60 * 60_000), endTime: new Date(now + 7 * 86_400_000), createdById: admin.id,
        secureMode: true, requirePhone: true, maxViolations: 3, batches: ["CSE-2022"],
        problems: { create: [
          { problemId: ids["reverse-words"], label: "A", points: 100, order: 0 },
          { problemId: ids["circle-area"], label: "B", points: 100, order: 1 },
        ] },
      },
    });
  }
  console.log(`✅ Seeded: admin ${admin.email}, ${students.length} students (password Student@123), ${problems.length} problems, contests.`);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
