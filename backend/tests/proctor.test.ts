import crypto from "crypto";
import request from "supertest";
import type { Contest, User } from "@prisma/client";
import { prisma } from "../src/lib/prisma";
import { PASSWORD, app, as, code, cookie, createContest, createProblem, createUser, minutesFromNow, post } from "./helpers";

const LAPTOP = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0 Safari/537.36 CodeCampusSecure/1.0.0";
const PHONE = "Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36";
const BROWSER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0 Safari/537.36";
const sign = (m: string, key = process.env.SECURE_APP_KEY!) => crypto.createHmac("sha256", key).update(m).digest("hex");

/** A real login from one device, as the browser would do it. */
async function device(user: User, ua: string) {
  const res = await post("/auth/student/login", { email: user.email, password: PASSWORD }).set("User-Agent", ua);
  expect(res.status).toBe(200);
  const access = cookie(res, "cc_access")!;
  const call = (method: "get" | "post") => (path: string, body?: object) =>
    request(app)[method](`/api/v1${path}`).set("Cookie", [access]).set("User-Agent", ua).send(body);
  return { get: call("get"), post: call("post") };
}
type Device = Awaited<ReturnType<typeof device>>;

async function start(laptop: Device, contest: Contest, key?: string) {
  const { nonce } = (await laptop.post(`/proctor/contests/${contest.id}/challenge`)).body.Data;
  return laptop.post(`/proctor/contests/${contest.id}/start`, { signature: sign(`start:${nonce}`, key), computer: "LAB-PC-7" });
}
const beat = (laptop: Device, id: string, ts = Date.now()) => laptop.post(`/proctor/sessions/${id}/heartbeat`, { ts, signature: sign(`beat:${id}:${ts}`) });
const link = async (laptop: Device, phone: Device, id: string) =>
  phone.post("/proctor/phone/link", { code: (await laptop.post(`/proctor/sessions/${id}/pair-code`)).body.Data.code });
const eventTypes = async (id: string) => (await prisma.proctorEvent.findMany({ where: { sessionId: id }, orderBy: { createdAt: "asc" } })).map((e) => e.type);

let user: User; let contest: Contest; let problem: { id: string; slug: string }; let other: { id: string; slug: string };
let laptop: Device; let phone: Device;

beforeEach(async () => {
  user = await createUser();
  [problem, other] = [await createProblem(), await createProblem()];
  contest = await createContest([problem], [user], { secureMode: true, maxViolations: 3 });
  laptop = await device(user, LAPTOP);
  phone = await device(user, PHONE);
});

const enter = async () => {
  const id = (await start(laptop, contest)).body.Data.id as string;
  expect((await link(laptop, phone, id)).status).toBe(200);
  return id;
};
const open = (d: Device, p = problem) => d.get(`/problems/${p.slug}`);
const send = (d: Device, p = problem) => d.post("/submissions", { problemId: p.id, contestId: p === problem ? contest.id : undefined, ...code });

describe("entering a secure exam", () => {
  it("refuses problems, runs and submissions outside the secure app", async () => {
    const browser = await device(user, BROWSER);
    for (const res of [await open(browser), await send(browser), await browser.post("/submissions/run", { problemId: problem.id, ...code })]) {
      expect(res.status).toBe(403);
      expect(res.body.Errors.code).toBe("EXAM_APP_REQUIRED");
    }
  });

  it("refuses to start without the app's key, and refuses a replayed challenge", async () => {
    expect((await start(laptop, contest, "wrong-key-wrong-key")).body.Errors.code).toBe("EXAM_APP_REQUIRED");
    const { nonce } = (await laptop.post(`/proctor/contests/${contest.id}/challenge`)).body.Data;
    const body = { signature: sign(`start:${nonce}`) };
    expect((await laptop.post(`/proctor/contests/${contest.id}/start`, body)).status).toBe(200);
    expect((await laptop.post(`/proctor/contests/${contest.id}/start`, body)).status).toBe(403);
  });

  it("needs the phone before any problem opens, then lets the student work", async () => {
    const res = await start(laptop, contest);
    expect(res.body.Data.state).toBe("WAITING_PHONE");
    expect((await open(laptop)).body.Errors.code).toBe("EXAM_PHONE_REQUIRED");
    expect((await link(laptop, phone, res.body.Data.id)).body.Data.state).toBe("ACTIVE");
    expect((await open(laptop)).status).toBe(200);
    expect((await send(laptop)).status).toBe(202);
  });

  it("can run without a phone when faculty switch that off", async () => {
    await prisma.contest.update({ where: { id: contest.id }, data: { requirePhone: false } });
    expect((await start(laptop, contest)).body.Data.state).toBe("ACTIVE");
    expect((await open(laptop)).status).toBe(200);
  });

  it("needs registration, and opens 15 minutes early but not sooner", async () => {
    const stranger = await createUser();
    expect((await start(await device(stranger, LAPTOP), contest)).status).toBe(403);
    await prisma.contest.update({ where: { id: contest.id }, data: { startTime: minutesFromNow(30) } });
    expect((await start(laptop, contest)).status).toBe(400);
    await prisma.contest.update({ where: { id: contest.id }, data: { startTime: minutesFromNow(10) } });
    expect((await start(laptop, contest)).status).toBe(200);
  });

  it("links only a phone signed in to the same account, once per code", async () => {
    const id = (await start(laptop, contest)).body.Data.id;
    const codeFor = async () => (await laptop.post(`/proctor/sessions/${id}/pair-code`)).body.Data.code as string;
    const friend = await device(await createUser(), PHONE);
    expect((await friend.post("/proctor/phone/link", { code: await codeFor() })).status).toBe(403);
    expect((await (await device(user, BROWSER)).post("/proctor/phone/link", { code: await codeFor() })).body.Errors.code).toBe("NOT_A_PHONE");
    const once = await codeFor();
    expect((await phone.post("/proctor/phone/link", { code: once.toLowerCase() })).status).toBe(200);
    expect((await phone.post("/proctor/phone/link", { code: once })).status).toBe(400);
  });

  it("does not affect students who are not in the exam", async () => {
    expect((await open(await device(await createUser(), BROWSER))).status).toBe(200);
  });
});

describe("during the exam", () => {
  it("closes everything else on every device", async () => {
    await enter();
    const browser = await device(user, BROWSER);
    for (const d of [laptop, browser]) {
      for (const res of [
        await open(d, other), await send(d, other), await d.get("/workspace/snippets"), await d.get(`/discussions/problems/${other.id}/messages`),
        await d.post("/submissions/run", { ...code, customInput: "1" }), await d.post("/ai/help", { kind: "HINT", problemId: other.id, ...code }),
      ]) {
        expect(res.status).toBe(403);
        expect(res.body.Errors.code).toBe("EXAM_ACTIVE");
      }
    }
    expect((await open(browser)).body.Errors.code).toBe("EXAM_OTHER_DEVICE");
  });

  it("hides solutions sent before the exam", async () => {
    const old = (await prisma.submission.create({ data: { userId: user.id, problemId: other.id, language: "c", code: "old", verdict: "ACCEPTED" } })).id;
    expect((await laptop.get("/submissions")).body.Data.total).toBe(1);
    await enter();
    expect((await laptop.get("/submissions")).body.Data.total).toBe(0);
    expect((await laptop.get(`/submissions/${old}`)).status).toBe(403);
  });

  it("pauses when the phone leaves the exam screen and resumes when it is back", async () => {
    const id = await enter();
    await phone.post("/proctor/phone/status", { visible: false });
    await phone.post("/proctor/phone/status", { visible: false }); // the same absence
    expect((await open(laptop)).body.Errors.code).toBe("EXAM_PHONE_AWAY");
    expect((await send(laptop)).status).toBe(403);
    const back = await phone.post("/proctor/phone/status", { visible: true });
    expect(back.body.Data).toMatchObject({ state: "ACTIVE", violationCount: 1 });
    expect((await open(laptop)).status).toBe(200);
    expect(await eventTypes(id)).toEqual(["EXAM_STARTED", "PHONE_LINKED", "PHONE_LEFT", "PHONE_RETURNED"]);
  });

  it("pauses when the phone goes silent (switched off, no network)", async () => {
    const id = await enter();
    await prisma.examSession.update({ where: { id }, data: { phoneSeenAt: new Date(Date.now() - 60_000) } });
    expect((await open(laptop)).body.Errors.code).toBe("EXAM_PHONE_AWAY");
    expect((await beat(laptop, id)).body.Data).toMatchObject({ state: "PHONE_AWAY", violationCount: 0 });
    expect(await eventTypes(id)).toContain("PHONE_OFFLINE");
  });

  it("stops when the secure app is closed", async () => {
    const id = await enter();
    await prisma.examSession.update({ where: { id }, data: { laptopSeenAt: new Date(Date.now() - 60_000) } });
    expect((await open(laptop)).body.Errors.code).toBe("EXAM_APP_OFFLINE");
    expect((await beat(laptop, id)).body.Data.state).toBe("ACTIVE");
    expect(await eventTypes(id)).toContain("APP_OFFLINE");
  });

  it("accepts only signed, current heartbeats", async () => {
    const id = await enter();
    expect((await laptop.post(`/proctor/sessions/${id}/heartbeat`, { ts: Date.now(), signature: "00" })).status).toBe(403);
    const late = await beat(laptop, id, Date.now() - 120_000);
    expect(late.status).toBe(409);
    expect(late.body.Errors.details.serverTime).toBeGreaterThan(0);
  });

  it("locks after the allowed violations, and only faculty can unlock", async () => {
    const id = await enter();
    await laptop.post(`/proctor/sessions/${id}/events`, { type: "KEY_BLOCKED", detail: "Alt+Tab" });
    await laptop.post(`/proctor/sessions/${id}/events`, { type: "FOCUS_LOST" });
    await laptop.post(`/proctor/sessions/${id}/events`, { type: "EXTRA_DISPLAY" });
    expect((await open(laptop)).status).toBe(200);
    expect((await laptop.post(`/proctor/sessions/${id}/events`, { type: "FORBIDDEN_APP", detail: "AnyDesk" })).body.Data.state).toBe("LOCKED");
    expect((await open(laptop)).body.Errors.code).toBe("EXAM_LOCKED");
    expect((await start(laptop, contest)).body.Data.state).toBe("LOCKED"); // restarting does not help
    expect((await laptop.post(`/proctor/sessions/${id}/unlock`)).status).toBe(403);

    const admin = as(await createUser("ADMIN"));
    expect((await admin.post(`/proctor/sessions/${id}/unlock`)).body.Data).toMatchObject({ state: "ACTIVE", violationCount: 0 });
    expect((await open(laptop)).status).toBe(200);
    const monitor = (await admin.get(`/proctor/contests/${contest.id}/monitor`)).body.Data.rows[0];
    expect(monitor.session).toMatchObject({ state: "ACTIVE", totalViolations: 3 });
    expect((await admin.get(`/proctor/sessions/${id}/events`)).body.Data.length).toBeGreaterThan(6);
  });

  it("does not let the app fake server or faculty events", async () => {
    const id = await enter();
    expect((await laptop.post(`/proctor/sessions/${id}/events`, { type: "UNLOCKED" })).status).toBe(400);
  });

  it("counts reopening the app as a violation and asks for the phone again", async () => {
    const id = await enter();
    const again = await device(user, LAPTOP);
    const res = await start(again, contest);
    expect(res.body.Data).toMatchObject({ id, state: "WAITING_PHONE", violationCount: 1 });
    expect((await open(laptop)).body.Errors.code).toBe("EXAM_OTHER_DEVICE");
    expect(await eventTypes(id)).toEqual(expect.arrayContaining(["LOGIN_ELSEWHERE", "APP_RESTARTED"]));
  });

  it("cannot be re-entered once finished, unless faculty reopen it", async () => {
    const id = await enter();
    await laptop.post(`/proctor/sessions/${id}/finish`);
    expect((await open(laptop)).body.Errors.code).toBe("EXAM_ENDED");
    expect((await start(laptop, contest)).body.Errors.code).toBe("EXAM_ENDED");
    expect((await laptop.get("/workspace/snippets")).status).toBe(200); // everything else is open again
    await as(await createUser("ADMIN")).post(`/proctor/sessions/${id}/reopen`);
    expect((await open(laptop)).status).toBe(200);
  });

  it("does not count coming back after faculty reopened the exam", async () => {
    const id = await enter();
    await laptop.post(`/proctor/sessions/${id}/finish`);
    expect((await laptop.get(`/contests/${contest.id}`)).body.Data.examFinished).toBe(true);
    await as(await createUser("ADMIN")).post(`/proctor/sessions/${id}/reopen`);
    expect((await start(await device(user, LAPTOP), contest)).body.Data).toMatchObject({ state: "WAITING_PHONE", violationCount: 0 });
  });

  it("keeps the monitor for faculty", async () => {
    const id = await enter();
    for (const path of [`/proctor/contests/${contest.id}/monitor`, `/proctor/sessions/${id}/events`]) expect((await laptop.get(path)).status).toBe(403);
    const stranger = await device(await createUser(), LAPTOP);
    expect((await beat(stranger, id)).status).toBe(404);
  });
});
