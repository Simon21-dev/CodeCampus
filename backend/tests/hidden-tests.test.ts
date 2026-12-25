import request from "supertest";
import { SECRET_INPUT, SECRET_OUTPUT, app, as, code, createContest, createProblem, createUser, judge, minutesFromNow } from "./helpers";
import { published } from "./fake-queue";

const expectNoSecrets = (body: unknown) => {
  const text = JSON.stringify(body);
  expect(text).not.toContain(SECRET_INPUT);
  expect(text).not.toContain(SECRET_OUTPUT);
};

describe("hidden test cases", () => {
  it("are left out of the problem page; only their number is shown", async () => {
    const problem = await createProblem();
    for (const res of [await request(app).get(`/api/v1/problems/${problem.slug}`), await as(await createUser()).get(`/problems/${problem.slug}`)]) {
      expect(res.status).toBe(200);
      expect(res.body.Data.samples).toHaveLength(1);
      expect(res.body.Data.samples[0]).toMatchObject({ input: "sample-in", expectedOutput: "sample-out" });
      expect(res.body.Data.hiddenCount).toBe(1);
      expectNoSecrets(res.body);
    }
  });

  it("are visible to faculty in the editor", async () => {
    const problem = await createProblem();
    const res = await as(await createUser("ADMIN")).get(`/problems/${problem.id}/full`);
    expect(res.body.Data.testCases).toHaveLength(2);
    expect(JSON.stringify(res.body)).toContain(SECRET_INPUT);
  });

  it.each(["ACCEPTED", "WRONG_ANSWER"] as const)("do not leak through a judged submission (%s)", async (verdict) => {
    const student = as(await createUser());
    const problem = await createProblem();
    const { id } = (await student.post("/submissions", { problemId: problem.id, ...code })).body.Data;
    expect(published[0].payload.tests).toHaveLength(2); // the judge does run the hidden test
    await judge(id, verdict);

    const res = await student.get(`/submissions/${id}`);
    expect(res.body.Data.verdict).toBe(verdict);
    expect(res.body.Data.results[0]).toMatchObject({ hidden: false, input: "sample-in", actual: "sample-out" });
    expect(res.body.Data.results[1]).toEqual({ index: 2, hidden: true, verdict, timeMs: 10, memoryKb: 1000 });
    expectNoSecrets(res.body);
    expectNoSecrets((await student.get("/submissions")).body);
  });

  it("are not used by Run", async () => {
    const student = as(await createUser());
    const problem = await createProblem();
    const { id } = (await student.post("/submissions/run", { problemId: problem.id, ...code })).body.Data;
    expect(published[0].payload.tests).toHaveLength(1);
    await judge(id, "ACCEPTED");
    const res = await student.get(`/submissions/runs/${id}`);
    expect(res.body.Data.status).toBe("DONE");
    expectNoSecrets(res.body);
  });
});

describe("test case rules", () => {
  const body = (visible: number, hidden: number) => ({
    title: "New problem", statement: "A long enough statement",
    testCases: [...Array(visible).fill(false), ...Array(hidden).fill(true)].map((isHidden) => ({ input: "1", expectedOutput: "1", isHidden })),
  });

  it.each([[1, 1, 201], [5, 1, 201], [0, 2, 400], [6, 1, 400], [2, 0, 400]])("%i visible + %i hidden gets %i", async (visible, hidden, status) => {
    expect((await as(await createUser("ADMIN")).post("/problems", body(visible, hidden))).status).toBe(status);
  });
});

describe("unpublished problems", () => {
  it("cannot be opened, run or submitted by students", async () => {
    const student = as(await createUser());
    const problem = await createProblem({ isPublished: false });
    expect((await student.get(`/problems/${problem.slug}`)).status).toBe(404);
    expect((await student.post("/submissions", { problemId: problem.id, ...code })).status).toBe(404);
    expect((await student.post("/submissions/run", { problemId: problem.id, ...code })).status).toBe(404);
    expect((await student.get("/problems?includeDrafts=true")).body.Data.total).toBe(0);
    expect(published).toHaveLength(0);
  });

  it("open to registered students once their contest starts", async () => {
    const [registered, outsider] = [await createUser(), await createUser()];
    const problem = await createProblem({ isPublished: false });
    await createContest([problem], [registered]);
    expect((await as(registered).get(`/problems/${problem.slug}`)).status).toBe(200);
    expect((await as(outsider).get(`/problems/${problem.slug}`)).status).toBe(404);
  });

  it("stay secret before the contest starts, even to registered students", async () => {
    const student = await createUser();
    const problem = await createProblem({ isPublished: false });
    const contest = await createContest([problem], [student], { startTime: minutesFromNow(10) });
    expect((await as(student).get(`/problems/${problem.slug}`)).status).toBe(404);
    const res = await as(student).get(`/contests/${contest.id}`);
    expect(res.body.Data.problems).toEqual([]);
    expect(res.body.Data.problemCount).toBe(1);
  });
});
