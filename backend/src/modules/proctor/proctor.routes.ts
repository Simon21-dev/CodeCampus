import crypto from "crypto";
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { Role } from "@prisma/client";
import { AppError, badRequest, forbidden, notFound, ok } from "../../lib/http";
import { describeDevice } from "../../lib/device";
import { prisma } from "../../lib/prisma";
import { redis } from "../../lib/redis";
import { parse } from "../../middlewares/validate";
import { requireAdmin, requireAuth, type AuthUser } from "../../middlewares/auth";
import * as svc from "./proctor.service";

const router = Router();
router.use(requireAuth);
// Generous for heartbeats from two devices, but stops a script flooding the event log.
router.use(rateLimit({ windowMs: 60_000, limit: 240, keyGenerator: (req) => req.auth!.id, standardHeaders: false, legacyHeaders: false }));

const ip = (req: { ip?: string }) => (req.ip ?? "").slice(0, 64) || null;
const PAIR_TTL_S = 5 * 60;
const nonceKey = (userId: string, contestId: string) => `exam:nonce:${userId}:${contestId}`;
const pairKey = (code: string) => `exam:pair:${code}`;

// ───────────────────────────── Laptop (CodeCampus Secure) ─────────────────────────────

/** The student's current exam, if any. Used to show the exam screen again after a reload. */
router.get("/active", async (req, res) => {
  const s = req.auth!.role === Role.STUDENT ? await svc.activeExam(req.auth!.id) : null;
  ok(res, s ? { ...svc.examView(s), onThisDevice: (await svc.familyOf(req.auth!)) === s.laptopFamilyId } : null);
});

router.post("/contests/:id/challenge", async (req, res) => {
  const nonce = crypto.randomBytes(24).toString("hex");
  await redis.set(nonceKey(req.auth!.id, String(req.params.id)), nonce, "EX", 60);
  ok(res, { nonce });
});

/** Start the exam, or take it over after the app was closed. */
router.post("/contests/:id/start", async (req, res) => {
  const { signature, computer } = parse(z.object({ signature: z.string().max(200), computer: z.string().trim().max(80).default("") }), req.body);
  const auth = req.auth!;
  const contestId = String(req.params.id);
  if (auth.role !== Role.STUDENT) throw forbidden("Only students can sit an exam");
  if (!svc.secureAppConfigured()) throw new AppError("Secure exams are not set up on this server (SECURE_APP_KEY is missing).", 503, "EXAM_NOT_CONFIGURED");

  const nonce = await redis.getdel(nonceKey(auth.id, contestId)); // single use
  if (!nonce || !svc.signatureValid(`start:${nonce}`, signature)) {
    throw new AppError("This exam can only be opened in the CodeCampus Secure app.", 403, "EXAM_APP_REQUIRED");
  }
  const contest = await prisma.contest.findUnique({ where: { id: contestId }, include: { participants: { where: { userId: auth.id } } } });
  if (!contest || !contest.secureMode) throw notFound("Exam not found");
  if (!contest.participants.length) throw forbidden("Register for the exam first");
  if (contest.endTime < new Date()) throw badRequest("This exam has ended");
  if (contest.startTime.getTime() - Date.now() > svc.EARLY_ENTRY_MS) throw badRequest("You can enter 15 minutes before the start");

  const familyId = await svc.familyOf(auth);
  if (!familyId) throw new AppError("Please sign in again", 401, "SESSION_EXPIRED");
  const laptop = {
    laptopFamilyId: familyId, laptopIp: ip(req), laptopSeenAt: new Date(),
    laptopDevice: [describeDevice(req.headers["user-agent"]).deviceName, computer].filter(Boolean).join(" · "),
  };
  const key = { contestId_userId: { contestId, userId: auth.id } };
  const existing = await prisma.examSession.findUnique({ where: key });
  if (existing?.endedAt) throw new AppError("You have already finished this exam", 403, "EXAM_ENDED");

  if (!existing) {
    const s = await prisma.examSession.create({ data: { contestId, userId: auth.id, ...laptop } });
    await svc.recordEvent(s.id, "EXAM_STARTED", "LAPTOP", laptop.laptopDevice);
  } else if (existing.laptopFamilyId !== familyId) {
    // A new login means the app was closed and opened again: count it, and link the phone afresh.
    await prisma.examSession.update({ where: key, data: { ...laptop, phoneFamilyId: null, phoneDevice: null, phonePairedAt: null, phoneSeenAt: null, phoneAwayAt: null } });
    // After faculty reopen a finished exam, coming back in is expected.
    const last = await prisma.proctorEvent.findFirst({ where: { sessionId: existing.id, type: { not: "LOGIN_ELSEWHERE" } }, orderBy: { createdAt: "desc" }, select: { type: true } });
    await svc.recordEvent(existing.id, last?.type === "REOPENED" ? "EXAM_STARTED" : "APP_RESTARTED", "LAPTOP", laptop.laptopDevice);
  } else {
    await prisma.examSession.update({ where: key, data: laptop });
  }
  ok(res, svc.examView(await prisma.examSession.findUniqueOrThrow({ where: key, include: { contest: true } })), "Exam opened");
});

async function laptopSession(auth: AuthUser, id: string) {
  const s = await prisma.examSession.findFirst({ where: { id, userId: auth.id }, include: { contest: true } });
  if (!s) throw notFound("Exam not found");
  if (s.laptopFamilyId !== (await svc.familyOf(auth))) throw new AppError("This exam is open on another device.", 403, "EXAM_OTHER_DEVICE");
  return s;
}

/** Every 5 s from the desktop app. `ts` is server time, so an old heartbeat cannot be replayed later. */
router.post("/sessions/:id/heartbeat", async (req, res) => {
  const { ts, signature } = parse(z.object({ ts: z.number().int(), signature: z.string().max(200) }), req.body);
  const id = String(req.params.id);
  if (Math.abs(Date.now() - ts) > 30_000) {
    throw new AppError("Clock out of step", 409, "EXAM_CLOCK", { serverTime: Date.now() });
  }
  if (!svc.signatureValid(`beat:${id}:${ts}`, signature)) throw new AppError("This exam can only be opened in the CodeCampus Secure app.", 403, "EXAM_APP_REQUIRED");
  let s = await laptopSession(req.auth!, id);
  if (!s.endedAt) s = await svc.laptopSignal(s);
  ok(res, { ...svc.examView(s), serverTime: Date.now() });
});

router.post("/sessions/:id/events", async (req, res) => {
  const { type, detail } = parse(z.object({ type: z.enum(svc.APP_EVENTS), detail: z.string().max(300).optional() }), req.body);
  const s = await laptopSession(req.auth!, String(req.params.id));
  if (!s.endedAt) await svc.recordEvent(s.id, type, "LAPTOP", detail);
  ok(res, svc.examView(await prisma.examSession.findUniqueOrThrow({ where: { id: s.id }, include: { contest: true } })));
});

/** A short-lived code shown on the laptop as a QR code and scanned by the phone. */
router.post("/sessions/:id/pair-code", async (req, res) => {
  const s = await laptopSession(req.auth!, String(req.params.id));
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no look-alikes: it can be typed by hand
  const code = Array.from({ length: 8 }, () => alphabet[crypto.randomInt(alphabet.length)]).join("");
  await redis.set(pairKey(code), s.id, "EX", PAIR_TTL_S);
  ok(res, { code, expiresInSeconds: PAIR_TTL_S });
});

router.post("/sessions/:id/finish", async (req, res) => {
  const s = await laptopSession(req.auth!, String(req.params.id));
  const done = await prisma.examSession.updateMany({ where: { id: s.id, endedAt: null }, data: { endedAt: new Date() } });
  if (done.count) await svc.recordEvent(s.id, "FINISHED", "LAPTOP");
  svc.notify(s.userId);
  ok(res, null, "Exam finished");
});

// ───────────────────────────── Phone ─────────────────────────────

router.post("/phone/link", async (req, res) => {
  const { code } = parse(z.object({ code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{8}$/, "The code has 8 letters and digits") }), req.body);
  const device = describeDevice(req.headers["user-agent"]);
  if (device.deviceType !== "PHONE") throw new AppError("Open this page on your phone.", 400, "NOT_A_PHONE");
  const id = await redis.get(pairKey(code));
  const s = id ? await prisma.examSession.findUnique({ where: { id }, include: { contest: true } }) : null;
  if (!s) throw badRequest("This code has expired. Scan the new one on your laptop.");
  if (s.userId !== req.auth!.id) throw forbidden("Sign in on the phone with the same account as on the laptop");
  const familyId = await svc.familyOf(req.auth!);
  if (!familyId || familyId === s.laptopFamilyId) throw badRequest("Use a different device from the laptop");
  await redis.del(pairKey(code));
  const now = new Date();
  const updated = await prisma.examSession.update({
    where: { id: s.id },
    data: { phoneFamilyId: familyId, phoneDevice: device.deviceName, phoneIp: ip(req), phonePairedAt: now, phoneSeenAt: now, phoneAwayAt: null },
    include: { contest: true },
  });
  await svc.recordEvent(s.id, "PHONE_LINKED", "PHONE", device.deviceName);
  svc.notify(s.userId);
  ok(res, { ...svc.examView(updated), title: s.contest.title }, "Phone linked");
});

async function phoneSession(auth: AuthUser) {
  const familyId = await svc.familyOf(auth);
  return familyId
    ? prisma.examSession.findFirst({ where: { userId: auth.id, phoneFamilyId: familyId, endedAt: null, contest: { endTime: { gte: new Date() } } }, include: { contest: true } })
    : null;
}

/** Every 5 s while linked, and once (sendBeacon) at the moment the exam screen is left. */
router.post("/phone/status", async (req, res) => {
  const { visible, detail } = parse(z.object({ visible: z.boolean(), detail: z.string().max(100).optional() }), req.body);
  const s = await phoneSession(req.auth!);
  if (!s) return ok(res, null);
  await svc.phoneSignal(s, visible, detail);
  const now = await prisma.examSession.findUniqueOrThrow({ where: { id: s.id }, include: { contest: true } });
  ok(res, { ...svc.examView(now), title: s.contest.title });
});

router.get("/phone/session", async (req, res) => {
  const s = await phoneSession(req.auth!);
  ok(res, s ? { ...svc.examView(s), title: s.contest.title } : null);
});

// ───────────────────────────── Faculty ─────────────────────────────

router.get("/contests/:id/monitor", requireAdmin, async (req, res) => {
  const contest = await prisma.contest.findUnique({
    where: { id: String(req.params.id) },
    include: {
      participants: { include: { user: { select: { id: true, name: true, rollNumber: true, batch: true } } }, orderBy: { joinedAt: "asc" } },
      examSessions: { include: { _count: { select: { events: { where: { violation: true } } } } } },
    },
  });
  if (!contest) throw notFound("Contest not found");
  const byUser = new Map(contest.examSessions.map((s) => [s.userId, s]));
  ok(res, {
    contest: { id: contest.id, title: contest.title, startTime: contest.startTime, endTime: contest.endTime, secureMode: contest.secureMode, maxViolations: contest.maxViolations },
    rows: contest.participants.map(({ user }) => {
      const s = byUser.get(user.id);
      return {
        user,
        session: s ? {
          ...svc.examView({ ...s, contest }), totalViolations: s._count.events, laptopIp: s.laptopIp, phoneIp: s.phoneIp,
          laptopSeenAt: s.laptopSeenAt, phoneSeenAt: s.phoneSeenAt,
        } : null,
      };
    }),
  });
});

router.get("/sessions/:id/events", requireAdmin, async (req, res) => {
  ok(res, await prisma.proctorEvent.findMany({ where: { sessionId: String(req.params.id) }, orderBy: { createdAt: "desc" }, take: 500 }));
});

const FACULTY_ACTIONS = {
  unlock: { event: "UNLOCKED", data: () => ({ lockedAt: null, lockReason: null, violationCount: 0 }) },
  lock: { event: "LOCKED", data: () => ({ lockedAt: new Date(), lockReason: "Locked by the invigilator" }) },
  end: { event: "ENDED_BY_FACULTY", data: () => ({ endedAt: new Date() }) },
  reopen: { event: "REOPENED", data: () => ({ endedAt: null }) },
  "reset-phone": { event: "PHONE_RESET", data: () => ({ phoneFamilyId: null, phoneDevice: null, phonePairedAt: null, phoneSeenAt: null, phoneAwayAt: null }) },
} as const;

router.post("/sessions/:id/:action", requireAdmin, async (req, res) => {
  const action = FACULTY_ACTIONS[String(req.params.action) as keyof typeof FACULTY_ACTIONS];
  if (!action) throw notFound("Unknown action");
  const s = await prisma.examSession.update({ where: { id: String(req.params.id) }, data: action.data(), include: { contest: true } });
  const by = await prisma.user.findUnique({ where: { id: req.auth!.id }, select: { name: true } });
  await svc.recordEvent(s.id, action.event, "FACULTY", `by ${by?.name ?? "faculty"}`);
  svc.notify(s.userId);
  ok(res, svc.examView(s));
});

export default router;
