import jwt from "jsonwebtoken";
import request from "supertest";
import { prisma } from "../src/lib/prisma";
import { PASSWORD, app, as, code, cookie, createProblem, createUser, post } from "./helpers";

const ADMIN_ONLY = [
  ["get", "/users"],
  ["post", "/users"],
  ["patch", "/users/x"],
  ["post", "/users/x/password"],
  ["patch", "/users/x/role"],
  ["post", "/problems"],
  ["put", "/problems/x"],
  ["patch", "/problems/x/publish"],
  ["delete", "/problems/x"],
  ["get", "/problems/x/full"],
  ["post", "/problems/tools/generate-outputs"],
  ["get", "/submissions/all"],
  ["post", "/contests"],
  ["put", "/contests/x"],
  ["delete", "/contests/x"],
  ["get", "/contests/x/participants"],
  ["post", "/contests/x/publish-problems"],
  ["post", "/leaderboard/rebuild"],
  ["get", "/analytics/overview"],
  ["get", "/users/logins"],
  ["get", "/contests/x/export"],
  ["get", "/contests/x/similarity"],
  ["get", "/proctor/contests/x/monitor"],
  ["post", "/proctor/sessions/x/unlock"],
] as const;

describe("faculty-only endpoints", () => {
  it.each(ADMIN_ONLY)("%s %s: 401 signed out, 403 for a student", async (method, path) => {
    expect((await request(app)[method](`/api/v1${path}`)).status).toBe(401);
    expect((await as(await createUser())[method](path)).status).toBe(403);
  });

  it("lets faculty in", async () => {
    const admin = as(await createUser("ADMIN"));
    for (const path of ["/users", "/submissions/all", "/analytics/overview"]) {
      expect((await admin.get(path)).status).toBe(200);
    }
  });
});

describe("access tokens", () => {
  const claims = { sub: "someone", role: "ADMIN", sid: "s" };
  const call = (token: string) => request(app).get("/api/v1/users").set("Authorization", `Bearer ${token}`);

  it("rejects a token signed with another secret", async () => {
    const res = await call(jwt.sign(claims, "x".repeat(40), { issuer: "codecampus" }));
    expect(res.status).toBe(401);
    expect(res.body.Errors.code).toBe("TOKEN_INVALID");
  });

  it("rejects an unsigned token", async () => {
    expect((await call(jwt.sign(claims, "", { algorithm: "none", issuer: "codecampus" }))).status).toBe(401);
  });

  it("reports an expired token so the client knows to refresh", async () => {
    const res = await call(jwt.sign(claims, process.env.ACCESS_TOKEN_SECRET!, { issuer: "codecampus", expiresIn: -10 }));
    expect(res.status).toBe(401);
    expect(res.body.Errors.code).toBe("TOKEN_EXPIRED");
  });
});

describe("user management", () => {
  it("creates a faculty account that can use the faculty portal", async () => {
    const admin = as(await createUser("ADMIN"));
    const res = await admin.post("/users", { name: "Prof", email: "prof@test.local", password: PASSWORD, role: "ADMIN" });
    expect(res.status).toBe(201);
    expect((await post("/auth/admin/login", { email: "prof@test.local", password: PASSWORD })).status).toBe(200);
  });

  it("stops faculty from disabling or demoting themselves", async () => {
    const me = await createUser("ADMIN");
    expect((await as(me).patch(`/users/${me.id}`, { isActive: false })).status).toBe(400);
    expect((await as(me).patch(`/users/${me.id}/role`, { role: "STUDENT" })).status).toBe(400);
  });

  it.each([
    ["disabling the account", "patch", "", { isActive: false }],
    ["resetting the password", "post", "/password", { newPassword: "Another123" }],
    ["changing the role", "patch", "/role", { role: "ADMIN" }],
  ] as const)("signs the user out after %s", async (_name, method, suffix, body) => {
    const admin = as(await createUser("ADMIN"));
    const student = await createUser();
    const session = cookie(await post("/auth/student/login", { email: student.email, password: PASSWORD }), "cc_refresh")!;
    expect((await admin[method](`/users/${student.id}${suffix}`, body)).status).toBe(200);
    expect((await post("/auth/refresh", undefined, [session])).status).toBe(401);
  });
});

describe("submission privacy", () => {
  it("shows a submission only to its owner and faculty", async () => {
    const owner = await createUser();
    const problem = await createProblem();
    const { id } = (await as(owner).post("/submissions", { problemId: problem.id, ...code })).body.Data;
    const other = as(await createUser());

    expect((await as(owner).get(`/submissions/${id}`)).body.Data.code).toBe(code.code);
    expect((await as(await createUser("ADMIN")).get(`/submissions/${id}`)).status).toBe(200);
    expect((await other.get(`/submissions/${id}`)).status).toBe(404);
    expect((await other.get("/submissions")).body.Data.total).toBe(0);
    expect(await prisma.submission.count()).toBe(1);
  });

  it("shows a run only to the person who started it", async () => {
    const owner = as(await createUser());
    const { id } = (await owner.post("/submissions/run", { ...code, customInput: "1" })).body.Data;
    expect((await owner.get(`/submissions/runs/${id}`)).status).toBe(200);
    expect((await as(await createUser()).get(`/submissions/runs/${id}`)).status).toBe(404);
  });
});
