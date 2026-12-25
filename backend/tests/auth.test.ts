import request from "supertest";
import { prisma } from "../src/lib/prisma";
import { PASSWORD, app, cookie, createUser, post } from "./helpers";

const refresh = (token: string) => post("/auth/refresh", undefined, [token]);

async function login(email: string) {
  const res = await post("/auth/student/login", { email, password: PASSWORD });
  expect(res.status).toBe(200);
  return cookie(res, "cc_refresh")!;
}

describe("sign-up", () => {
  const body = { name: "Asha", email: "Asha@Test.local", password: PASSWORD };

  it("creates a student, signs them in and never returns the password hash", async () => {
    const res = await post("/auth/signup", body);
    expect(res.status).toBe(201);
    expect(res.body.Data).toMatchObject({ email: "asha@test.local", role: "STUDENT" });
    expect(JSON.stringify(res.body)).not.toContain("passwordHash");

    const me = await request(app).get("/api/v1/auth/me").set("Cookie", [cookie(res, "cc_access")!]);
    expect(me.status).toBe(200);
    expect(me.body.Data.email).toBe("asha@test.local");

    const saved = await prisma.user.findUniqueOrThrow({ where: { email: "asha@test.local" } });
    expect(saved.passwordHash).not.toContain(PASSWORD);
  });

  it("sets httpOnly cookies", async () => {
    const res = await post("/auth/signup", body);
    const cookies = res.headers["set-cookie"] as unknown as string[];
    expect(cookies).toHaveLength(2);
    for (const c of cookies) expect(c).toContain("HttpOnly");
  });

  it("ignores a role sent in the body", async () => {
    const res = await post("/auth/signup", { ...body, role: "ADMIN" });
    expect(res.body.Data.role).toBe("STUDENT");
  });

  it("rejects an e-mail that is already used, whatever its letter case", async () => {
    await post("/auth/signup", body);
    const res = await post("/auth/signup", { ...body, email: "ASHA@test.local" });
    expect(res.status).toBe(409);
  });

  it.each(["short1", "nodigitshere", "1234567890"])("rejects the weak password %s", async (password) => {
    expect((await post("/auth/signup", { ...body, password })).status).toBe(400);
  });
});

describe("login", () => {
  it("gives the same answer for a wrong password and an unknown e-mail", async () => {
    const user = await createUser();
    const wrong = await post("/auth/student/login", { email: user.email, password: "Wrong12345" });
    const unknown = await post("/auth/student/login", { email: "nobody@test.local", password: "Wrong12345" });
    expect(wrong.status).toBe(401);
    expect(wrong.body).toEqual(unknown.body);
    expect(unknown.status).toBe(401);
  });

  it.each([
    ["ADMIN", "/auth/admin/login", 200],
    ["ADMIN", "/auth/student/login", 403],
    ["STUDENT", "/auth/student/login", 200],
    ["STUDENT", "/auth/admin/login", 403],
  ] as const)("%s at %s gets %i", async (role, path, status) => {
    const user = await createUser(role);
    const res = await post(path, { email: user.email, password: PASSWORD });
    expect(res.status).toBe(status);
    expect(!!cookie(res, "cc_access")).toBe(status === 200);
    if (status === 403) expect(res.body.Errors.code).toBe("WRONG_PORTAL");
  });

  it("rejects a disabled account", async () => {
    const user = await createUser("STUDENT", { isActive: false });
    const res = await post("/auth/student/login", { email: user.email, password: PASSWORD });
    expect(res.status).toBe(403);
    expect(res.body.Errors.code).toBe("ACCOUNT_DISABLED");
  });

  it("blocks the faculty portal after 10 attempts from one address", async () => {
    const attempt = () =>
      request(app).post("/api/v1/auth/admin/login").set("X-Forwarded-For", "192.0.2.1").send({ email: "x@test.local", password: "Wrong12345" });
    for (let i = 0; i < 10; i++) expect((await attempt()).status).toBe(401);
    expect((await attempt()).status).toBe(429);
  });

  it("lets a whole class sign in from one college address", async () => {
    const users = await Promise.all(Array.from({ length: 45 }, () => createUser()));
    const results = await Promise.all(users.map((u) =>
      request(app).post("/api/v1/auth/student/login").set("X-Forwarded-For", "10.20.30.40").send({ email: u.email, password: PASSWORD })));
    expect(results.map((r) => r.status).filter((x) => x !== 200)).toEqual([]);
  });
});

describe("sessions", () => {
  it("replaces the refresh token on every refresh", async () => {
    const user = await createUser();
    const first = await login(user.email);
    const res = await refresh(first);
    expect(res.status).toBe(200);
    expect(cookie(res, "cc_access")).toBeDefined();
    expect(cookie(res, "cc_refresh")).toBeDefined();
    expect(cookie(res, "cc_refresh")).not.toBe(first);
  });

  it("allows a second tab to refresh at the same moment", async () => {
    const user = await createUser();
    const first = await login(user.email);
    const next = cookie(await refresh(first), "cc_refresh")!;
    expect((await refresh(first)).status).toBe(200);
    expect((await refresh(next)).status).toBe(200);
  });

  it("treats later reuse of an old token as theft and ends the whole session", async () => {
    const user = await createUser();
    const stolen = await login(user.email);
    const next = cookie(await refresh(stolen), "cc_refresh")!;
    // Move the rotation outside the 30-second grace window.
    await prisma.session.updateMany({ where: { replacedBy: { not: null } }, data: { revokedAt: new Date(Date.now() - 60_000) } });

    const reuse = await refresh(stolen);
    expect(reuse.status).toBe(401);
    expect(reuse.body.Errors.code).toBe("SESSION_REVOKED");
    expect((await refresh(next)).status).toBe(401);
  });

  it("makes the refresh token useless after logout, but keeps other devices signed in", async () => {
    const user = await createUser();
    const laptop = await login(user.email);
    const phone = await login(user.email);
    expect((await post("/auth/logout", undefined, [laptop])).status).toBe(200);
    expect((await refresh(laptop)).status).toBe(401);
    expect((await refresh(phone)).status).toBe(200);
  });

  it("rejects an expired session", async () => {
    const user = await createUser();
    const token = await login(user.email);
    await prisma.session.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await refresh(token)).body.Errors.code).toBe("SESSION_EXPIRED");
  });

  it("signs out other devices when the password changes", async () => {
    const user = await createUser();
    const other = await login(user.email);
    const res = await post("/auth/student/login", { email: user.email, password: PASSWORD });
    const change = await request(app).put("/api/v1/auth/change-password").set("Cookie", [cookie(res, "cc_access")!])
      .send({ currentPassword: PASSWORD, newPassword: "NewPassw0rd1" });
    expect(change.status).toBe(200);
    expect((await refresh(other)).status).toBe(401);
    expect((await refresh(cookie(res, "cc_refresh")!)).status).toBe(200);
    expect((await post("/auth/student/login", { email: user.email, password: PASSWORD })).status).toBe(401);
    expect((await post("/auth/student/login", { email: user.email, password: "NewPassw0rd1" })).status).toBe(200);
  });
});
