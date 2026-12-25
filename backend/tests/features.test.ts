import ExcelJS from "exceljs";
import jwt from "jsonwebtoken";
import request from "supertest";
import * as mailer from "../src/lib/mailer";
import { prisma } from "../src/lib/prisma";
import { fingerprint, similarity } from "../src/modules/plagiarism/similarity";
import { PASSWORD, app, as, code, cookie, createContest, createProblem, createUser, minutesFromNow, post } from "./helpers";
import { published } from "./fake-queue";

const mockCreate = jest.fn();
jest.mock("@anthropic-ai/sdk", () => {
  class RateLimitError extends Error {}
  return { __esModule: true, default: Object.assign(jest.fn(() => ({ beta: { messages: { create: (...a: unknown[]) => mockCreate(...a) } } })), { RateLimitError }) };
});

describe("password reset by e-mail", () => {
  let sent: string[];
  beforeEach(() => { sent = []; jest.spyOn(mailer, "sendMail").mockImplementation(async (_to, _s, text) => { sent.push(text); }); });
  const token = () => /token=([\w-]+)/.exec(sent[0])![1];
  const reset = (t: string, newPassword = "BrandNew123") => post("/auth/reset-password", { token: t, newPassword });

  it("sends a one-time link that changes the password and signs out every device", async () => {
    const user = await createUser();
    const session = cookie(await post("/auth/student/login", { email: user.email, password: PASSWORD }), "cc_refresh")!;
    await post("/auth/forgot-password", { email: user.email });
    expect((await reset(token())).status).toBe(200);
    expect((await reset(token(), "Another1234")).status).toBe(400);
    expect((await post("/auth/refresh", undefined, [session])).status).toBe(401);
    expect((await post("/auth/student/login", { email: user.email, password: "BrandNew123" })).status).toBe(200);
  });

  it("does not reveal whether an account exists", async () => {
    const user = await createUser();
    const [yes, no] = [await post("/auth/forgot-password", { email: user.email }), await post("/auth/forgot-password", { email: "nobody@test.local" })];
    expect(yes.body).toEqual(no.body);
    expect(sent).toHaveLength(1);
  });

  it("rejects expired links and weak passwords", async () => {
    await post("/auth/forgot-password", { email: (await createUser()).email });
    expect((await reset(token(), "short")).status).toBe(400);
    await prisma.passwordReset.updateMany({ data: { expiresAt: new Date(Date.now() - 1) } });
    expect((await reset(token())).status).toBe(400);
  });
});

describe("college single sign-on", () => {
  let claims: Record<string, unknown>;
  let nonce = "";
  beforeEach(() => {
    claims = {};
    jest.spyOn(globalThis, "fetch").mockImplementation(async (url) => new Response(JSON.stringify(
      String(url).includes("openid-configuration")
        ? { issuer: "https://sso.test", authorization_endpoint: "https://sso.test/auth", token_endpoint: "https://sso.test/token" }
        : { id_token: jwt.sign({ iss: "https://sso.test", aud: "codecampus", sub: "u-1", nonce, email: "asha@college.test", email_verified: true, name: "Asha", ...claims }, "k", { expiresIn: "5m" }) },
    )));
  });
  afterEach(() => jest.restoreAllMocks());

  async function signIn() {
    const begin = await request(app).get("/api/v1/auth/sso/start").set("X-Forwarded-For", `10.9.0.${Math.floor(Math.random() * 250)}`);
    const url = new URL(begin.headers.location);
    nonce = url.searchParams.get("nonce")!;
    const back = (cookies: string[]) => request(app).get(`/api/v1/auth/sso/callback?code=c&state=${url.searchParams.get("state")}`).set("Cookie", cookies);
    return { back, stateCookie: cookie(begin, "cc_sso")! };
  }

  it("creates a student account and signs in", async () => {
    const { back, stateCookie } = await signIn();
    const res = await back([stateCookie]);
    expect(res.headers.location).toMatch(/\/$/);
    expect(cookie(res, "cc_access")).toBeDefined();
    expect(await prisma.user.findUnique({ where: { email: "asha@college.test" } })).toMatchObject({ role: "STUDENT", ssoSubject: "https://sso.test|u-1" });
    expect((await back([stateCookie])).headers.location).toContain("error="); // single use
  });

  it.each([
    ["another college's address", { email: "x@gmail.com" }], ["an unverified address", { email_verified: false }],
    ["a token for another app", { aud: "other" }], ["a wrong nonce", { nonce: "old" }], ["another issuer", { iss: "https://evil.test" }],
  ])("rejects %s", async (_n, bad) => {
    const { back, stateCookie } = await signIn();
    claims = bad;
    const res = await back([stateCookie]);
    expect(res.headers.location).toContain("/login?error=");
    expect(cookie(res, "cc_access")).toBeUndefined();
  });

  it("rejects a reply that did not start in this browser", async () => {
    const { back } = await signIn();
    expect((await back([])).headers.location).toContain("error=");
  });

  it("drops the old password when it takes over an unverified account", async () => {
    await createUser("STUDENT", { email: "asha@college.test" }); // could have been anyone
    const { back, stateCookie } = await signIn();
    expect(cookie(await back([stateCookie]), "cc_access")).toBeDefined();
    expect((await post("/auth/student/login", { email: "asha@college.test", password: PASSWORD })).status).toBe(401);
  });
});

describe("batches and marks", () => {
  it("shows a batch's test only to that batch", async () => {
    const [cse, ece] = [await createUser("STUDENT", { batch: "CSE" }), await createUser("STUDENT", { batch: "ECE" })];
    const contest = await createContest([await createProblem()], [], { batches: ["CSE"] });
    expect((await as(cse).get("/contests")).body.Data.total).toBe(1);
    expect((await as(ece).get("/contests")).body.Data.total).toBe(0);
    expect((await request(app).get("/api/v1/contests")).body.Data.total).toBe(0);
    for (const [u, status] of [[cse, 200], [ece, 404]] as const) {
      expect((await as(u).get(`/contests/${contest.id}`)).status).toBe(status);
      expect((await as(u).get(`/contests/${contest.id}/leaderboard`)).status).toBe(status);
      expect((await as(u).post(`/contests/${contest.id}/register`)).status).toBe(status);
    }
  });

  it("does not let students move themselves to another batch", async () => {
    const user = await createUser("STUDENT", { batch: "CSE" });
    expect((await as(user).patch("/auth/me", { batch: "ECE" })).status).toBe(400);
    expect((await as(user).patch("/auth/me", { batch: null })).status).toBe(400);
    expect((await as(user).patch("/auth/me", { batch: "CSE", name: "New Name" })).status).toBe(200);
    expect((await as(await createUser()).patch("/auth/me", { batch: "CSE" })).status).toBe(200); // first time
  });

  it("exports marks with absentees", async () => {
    const [present, absent] = [await createUser("STUDENT", { batch: "CSE" }), await createUser("STUDENT", { batch: "CSE" })];
    await createUser("STUDENT", { batch: "ECE" });
    const problem = await createProblem();
    const contest = await createContest([{ id: problem.id, points: 50 }], [present], { batches: ["CSE"] });
    await prisma.submission.create({ data: { userId: present.id, problemId: problem.id, contestId: contest.id, language: "c", code: "x", verdict: "ACCEPTED" } });
    await prisma.contestProblemResult.create({ data: { contestId: contest.id, userId: present.id, problemId: problem.id, solved: true, points: 50, penalty: 7 } });

    expect((await as(present).get(`/contests/${contest.id}/export`)).status).toBe(403);
    const res = await as(await createUser("ADMIN")).get(`/contests/${contest.id}/export`).buffer(true).parse((r, cb) => { const c: Buffer[] = []; r.on("data", (d) => c.push(d)); r.on("end", () => cb(null, Buffer.concat(c))); });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body);
    const rows = wb.getWorksheet("Marks")!.getSheetValues().slice(2).map((r) => (r as unknown[]).slice(1));
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual([1, undefined, present.name, present.email, "CSE", "Present", 50, 50, 100, 7]);
    expect(rows[1]).toEqual(["", undefined, absent.name, absent.email, "CSE", "Absent", 0, 0, 0, 0]);
  });
});

const ORIGINAL = `#include <stdio.h>
int main() {
  int n; scanf("%d", &n);
  long long best = -1000000, cur = 0;
  for (int i = 0; i < n; i++) { // Kadane
    int x; scanf("%d", &x);
    if (cur + x > x) cur = cur + x; else cur = x;
    if (cur > best) best = cur;
  }
  printf("%lld\\n", best);
  return 0;
}`;
const RENAMED = `#include <stdio.h>
/* my own work */
int main()
{
    int count;
    scanf("%d", &count);
    long long answer = -999999, running = 0;
    for (int k = 0; k < count; k++) {
        int value;
        scanf("%d", &value);
        if (running + value > value) running = running + value;
        else running = value;
        if (running > answer) answer = running;
    }
    printf("%lld\\n", answer);
    return 0;
}`;
const DIFFERENT = `#include <iostream>
#include <vector>
using namespace std;
int main() {
  int n; cin >> n; vector<long long> p(n + 1);
  for (int i = 1; i <= n; i++) { cin >> p[i]; p[i] += p[i - 1]; }
  long long low = p[0], ans = p[1];
  for (int i = 1; i <= n; i++) { ans = max(ans, p[i] - low); low = min(low, p[i]); }
  cout << ans << endl;
}`;

describe("plagiarism detection", () => {
  it("sees through renamed variables, comments and layout", () => {
    const [a, b, c] = [fingerprint(ORIGINAL, "c"), fingerprint(RENAMED, "c"), fingerprint(DIFFERENT, "cpp")];
    expect(similarity(a, b)).toBeGreaterThan(90);
    expect(similarity(a, c)).toBeLessThan(40);
  });

  it("reports similar pairs to faculty only", async () => {
    const [x, y, z] = [await createUser(), await createUser(), await createUser()];
    const problem = await createProblem();
    const contest = await createContest([problem], [x, y, z]);
    const add = (u: { id: string }, source: string, verdict: "ACCEPTED" | "WRONG_ANSWER" = "ACCEPTED", language = "cpp") =>
      prisma.submission.create({ data: { userId: u.id, problemId: problem.id, contestId: contest.id, language, code: source, verdict } });
    await add(x, ORIGINAL);
    await add(x, "int main(){}", "WRONG_ANSWER"); // the accepted program is the one compared
    await add(y, RENAMED);
    await add(z, DIFFERENT);
    expect((await as(x).get(`/contests/${contest.id}/similarity`)).status).toBe(403);
    const { pairs, compared } = (await as(await createUser("ADMIN")).get(`/contests/${contest.id}/similarity`)).body.Data;
    expect(compared).toBe(3);
    expect(pairs).toHaveLength(1);
    expect([pairs[0].a.user.id, pairs[0].b.user.id].sort()).toEqual([x.id, y.id].sort());
  });
});

describe("answer checkers", () => {
  const body = { title: "Checker", statement: "A long enough statement", isPublished: true,
    testCases: [{ input: "1", expectedOutput: "1", isHidden: false }, { input: "2", expectedOutput: "2", isHidden: true }] };

  it("sends the checker to the judge but never to students", async () => {
    const admin = as(await createUser("ADMIN"));
    const res = await admin.post("/problems", { ...body, checkerType: "CUSTOM", checkerLanguage: "python", checkerCode: "SECRET_CHECKER" });
    expect(res.status).toBe(201);
    const student = as(await createUser());
    const view = await student.get(`/problems/${res.body.Data.slug}`);
    expect(view.status).toBe(200);
    expect(JSON.stringify(view.body)).not.toContain("SECRET_CHECKER");
    await student.post("/submissions", { problemId: res.body.Data.id, ...code });
    expect(published[0].payload.checker).toEqual({ type: "CUSTOM", language: "python", code: "SECRET_CHECKER" });
  });

  it("needs a program for the custom type", async () => {
    expect((await as(await createUser("ADMIN")).post("/problems", { ...body, checkerType: "CUSTOM" })).status).toBe(400);
  });
});

describe("AI help", () => {
  const ask = async (u: Awaited<ReturnType<typeof createUser>>, problemId: string) => as(u).post("/ai/help", { kind: "HINT", problemId, ...code });
  beforeEach(() => { mockCreate.mockReset().mockResolvedValue({ stop_reason: "end_turn", content: [{ type: "text", text: "Think about the first element." }] }); });

  it("answers while practising, without hidden tests, up to the hourly limit", async () => {
    const [user, problem] = [await createUser(), await createProblem()];
    const res = await ask(user, problem.id);
    expect(res.body.Data).toEqual({ kind: "HINT", text: "Think about the first element." });
    expect(JSON.stringify(mockCreate.mock.calls)).not.toContain("HIDDEN-");
    await ask(user, problem.id); await ask(user, problem.id);
    expect((await ask(user, problem.id)).status).toBe(429);
  });

  it("is off in every contest, for the contest's problems and any other", async () => {
    const [user, inContest, other] = [await createUser(), await createProblem(), await createProblem()];
    const contest = await createContest([inContest], [user]);
    expect((await ask(user, inContest.id)).body.Errors.code).toBe("AI_CONTEST");
    expect((await ask(user, other.id)).body.Errors.code).toBe("AI_CONTEST");
    expect((await ask(await createUser(), inContest.id)).body.Errors.code).toBe("AI_CONTEST"); // a friend outside the contest
    expect(mockCreate).not.toHaveBeenCalled();
    await prisma.contest.update({ where: { id: contest.id }, data: { endTime: minutesFromNow(-1) } });
    expect((await ask(user, inContest.id)).status).toBe(200);
  });

  it("reports a refusal or an outage as an error, not as advice", async () => {
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    const [user, problem] = [await createUser(), await createProblem()];
    mockCreate.mockResolvedValueOnce({ stop_reason: "refusal", content: [] });
    expect((await ask(user, problem.id)).status).toBe(502);
    mockCreate.mockRejectedValueOnce(new Error("down"));
    expect((await ask(user, problem.id)).status).toBe(502);
  });
});
