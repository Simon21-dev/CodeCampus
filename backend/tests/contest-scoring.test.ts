import type { Contest, User } from "@prisma/client";
import { prisma } from "../src/lib/prisma";
import { redis } from "../src/lib/redis";
import type { JudgeResult } from "../src/modules/judge/judge.types";
import { as, code, createContest, createProblem, createUser, judge, minutesFromNow } from "./helpers";

type Problem = { id: string };

/** Submit to the contest as if `minute` minutes had passed since it started. Returns the submission id. */
async function submit(contest: Contest, user: User, problem: Problem, minute: number) {
  const res = await as(user).post("/submissions", { problemId: problem.id, contestId: contest.id, ...code });
  expect(res.status).toBe(202);
  await prisma.submission.update({
    where: { id: res.body.Data.id },
    data: { createdAt: new Date(contest.startTime.getTime() + minute * 60_000 + 30_000) },
  });
  return res.body.Data.id as string;
}

const attempt = async (c: Contest, u: User, p: Problem, minute: number, verdict: JudgeResult["verdict"]) =>
  judge(await submit(c, u, p, minute), verdict);

const standings = async (contest: Contest, user: User) =>
  (await as(user).get(`/contests/${contest.id}/leaderboard`)).body.Data.rows as Array<Record<string, any>>;

describe("scoring", () => {
  let user: User;
  let a: Problem;
  let b: Problem;
  let contest: Contest;

  beforeEach(async () => {
    user = await createUser();
    [a, b] = [await createProblem({ isPublished: false }), await createProblem({ isPublished: false })];
    contest = await createContest([{ id: a.id, points: 100 }, { id: b.id, points: 250 }], [user], { penaltyMinutes: 10 });
  });

  it("gives the problem's points and a penalty of the minutes taken", async () => {
    await attempt(contest, user, a, 12, "ACCEPTED");
    expect((await standings(contest, user))[0]).toMatchObject({ rank: 1, points: 100, penalty: 12, solved: 1 });
  });

  it("adds the penalty for each wrong attempt before solving", async () => {
    await attempt(contest, user, a, 5, "WRONG_ANSWER");
    await attempt(contest, user, a, 8, "TIME_LIMIT_EXCEEDED");
    await attempt(contest, user, a, 20, "ACCEPTED");
    const [row] = await standings(contest, user);
    expect(row).toMatchObject({ points: 100, penalty: 40 });
    expect(row.problems[a.id]).toMatchObject({ solved: true, wrongAttempts: 2 });
  });

  it.each(["COMPILATION_ERROR", "INTERNAL_ERROR"] as const)("does not penalise %s", async (verdict) => {
    await attempt(contest, user, a, 5, verdict);
    await attempt(contest, user, a, 20, "ACCEPTED");
    expect((await standings(contest, user))[0].penalty).toBe(20);
  });

  it("does not penalise wrong attempts on a problem that is never solved", async () => {
    await attempt(contest, user, b, 3, "WRONG_ANSWER");
    await attempt(contest, user, a, 10, "ACCEPTED");
    expect((await standings(contest, user))[0]).toMatchObject({ points: 100, penalty: 10, solved: 1 });
  });

  it("ignores further submissions once a problem is solved", async () => {
    await attempt(contest, user, a, 10, "ACCEPTED");
    await attempt(contest, user, a, 15, "WRONG_ANSWER");
    await attempt(contest, user, a, 20, "ACCEPTED");
    expect((await standings(contest, user))[0]).toMatchObject({ points: 100, penalty: 10 });
  });

  it("sums points and penalties over problems", async () => {
    await attempt(contest, user, a, 10, "ACCEPTED");
    await attempt(contest, user, b, 30, "ACCEPTED");
    expect((await standings(contest, user))[0]).toMatchObject({ points: 350, penalty: 40, solved: 2 });
  });

  it("counts a result delivered twice only once", async () => {
    const id = await submit(contest, user, a, 5);
    await judge(id, "WRONG_ANSWER");
    await judge(id, "WRONG_ANSWER");
    await attempt(contest, user, a, 20, "ACCEPTED");
    expect((await standings(contest, user))[0].penalty).toBe(30);
  });

  it("scores a submission sent in time but judged after the end", async () => {
    const id = await submit(contest, user, a, 10);
    await prisma.contest.update({ where: { id: contest.id }, data: { endTime: minutesFromNow(-1) } });
    await judge(id, "ACCEPTED");
    expect((await standings(contest, user))[0].points).toBe(100);
  });

  it("penalises wrong attempts sent without the contest id", async () => {
    const res = await as(user).post("/submissions", { problemId: a.id, ...code });
    expect(res.status).toBe(202);
    await judge(res.body.Data.id, "WRONG_ANSWER");
    // Dated before the accepted answer, which attempt() sends "at minute 20".
    await prisma.submission.update({ where: { id: res.body.Data.id }, data: { createdAt: new Date(contest.startTime.getTime() + 5 * 60_000) } });
    await attempt(contest, user, a, 20, "ACCEPTED");
    expect((await standings(contest, user))[0].penalty).toBe(30);
  });

  it("gives the same score when results come back in a different order", async () => {
    const wrong = await submit(contest, user, a, 5);
    const right = await submit(contest, user, a, 20);
    await Promise.all([judge(right, "ACCEPTED"), judge(wrong, "WRONG_ANSWER")]);
    expect((await standings(contest, user))[0]).toMatchObject({ points: 100, penalty: 30 });
  });

  it("updates points already earned when faculty change a problem's points", async () => {
    await attempt(contest, user, a, 10, "ACCEPTED");
    const res = await as(await createUser("ADMIN")).put(`/contests/${contest.id}`, {
      title: contest.title, startTime: contest.startTime, endTime: contest.endTime, penaltyMinutes: 10,
      problems: [{ problemId: a.id, points: 500 }, { problemId: b.id, points: 250 }],
    });
    expect(res.status).toBe(200);
    expect((await standings(contest, user))[0].points).toBe(500);
  });
});

describe("ranking", () => {
  it("orders by points, then lower penalty, and survives a Redis flush", async () => {
    const [slow, fast, top, idle] = [await createUser(), await createUser(), await createUser(), await createUser()];
    const [a, b] = [await createProblem(), await createProblem()];
    const contest = await createContest([{ id: a.id, points: 100 }, { id: b.id, points: 200 }], [slow, fast, top, idle]);
    await attempt(contest, slow, a, 40, "ACCEPTED");
    await attempt(contest, fast, a, 5, "ACCEPTED");
    await attempt(contest, top, b, 50, "ACCEPTED");

    const expected = [top.id, fast.id, slow.id, idle.id];
    await redis.del(`lb:contest:${contest.id}`);
    expect((await standings(contest, top)).map((r) => r.userId)).toEqual(expected);
  });

  it("moves students as verdicts arrive", async () => {
    const [x, y] = [await createUser(), await createUser()];
    const [a, b] = [await createProblem(), await createProblem()];
    const contest = await createContest([a, b], [x, y]);
    await attempt(contest, x, a, 10, "ACCEPTED");
    expect((await standings(contest, x))[0].userId).toBe(x.id);
    await attempt(contest, y, a, 20, "ACCEPTED");
    await attempt(contest, y, b, 30, "ACCEPTED");
    expect((await standings(contest, x)).map((r) => r.userId)).toEqual([y.id, x.id]);
  });
});

describe("who may submit to a contest", () => {
  const send = async (user: User, contest: Contest, problem: Problem) =>
    (await as(user).post("/submissions", { problemId: problem.id, contestId: contest.id, ...code })).status;

  it("requires registration", async () => {
    const user = await createUser();
    const problem = await createProblem();
    const contest = await createContest([problem]);
    expect(await send(user, contest, problem)).toBe(403);
    expect((await as(user).post(`/contests/${contest.id}/register`)).status).toBe(200);
    expect(await send(user, contest, problem)).toBe(202);
  });

  it("rejects submissions before the start, after the end, and for other problems", async () => {
    const user = await createUser();
    const [problem, other] = [await createProblem(), await createProblem()];
    const upcoming = await createContest([problem], [user], { startTime: minutesFromNow(10) });
    const ended = await createContest([problem], [user], { endTime: minutesFromNow(-1) });
    const running = await createContest([problem], [user]);
    expect(await send(user, upcoming, problem)).toBe(400);
    expect(await send(user, ended, problem)).toBe(400);
    expect(await send(user, running, other)).toBe(400);
  });

  it("does not let faculty register, or anyone join a finished contest", async () => {
    const problem = await createProblem();
    const running = await createContest([problem]);
    const ended = await createContest([problem], [], { endTime: minutesFromNow(-1) });
    expect((await as(await createUser("ADMIN")).post(`/contests/${running.id}/register`)).status).toBe(403);
    expect((await as(await createUser()).post(`/contests/${ended.id}/register`)).status).toBe(400);
  });

  it("hides the faculty creator's id from students but shows it to faculty", async () => {
    const problem = await createProblem();
    const contest = await createContest([problem]);
    const student = await as(await createUser()).get(`/contests/${contest.id}`);
    expect(student.status).toBe(200);
    expect(student.body.Data.createdById).toBeUndefined();
    const admin = await as(await createUser("ADMIN")).get(`/contests/${contest.id}`);
    expect("createdById" in admin.body.Data).toBe(true);
  });
});
