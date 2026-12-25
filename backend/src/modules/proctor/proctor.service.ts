/**
 * Secure exams.
 *
 * A secure contest can only be sat with two devices at once:
 *   laptop  the CodeCampus Secure desktop app, which locks the screen. It proves itself by
 *           signing a server challenge, then every heartbeat, with SECURE_APP_KEY.
 *   phone   signed in to the same account, linked by QR code, showing the exam screen.
 * The server decides: problems, runs and submissions are refused (assertExamAccess) unless both
 * devices were heard from in the last few seconds and the exam is not locked. The apps only report.
 */
import crypto from "crypto";
import { Contest, ExamSession, Role } from "@prisma/client";
import { env } from "../../config/env";
import { AppError } from "../../lib/http";
import { prisma } from "../../lib/prisma";
import { emitToUser } from "../../lib/realtime";
import type { AuthUser } from "../../middlewares/auth";

/** Devices report every 5 s; three missed reports count as gone. */
export const STALE_MS = 20_000;
/** Students may open the exam and link their phone this long before it starts. */
export const EARLY_ENTRY_MS = 15 * 60_000;

/** Every event, and whether it counts towards the contest's violation limit. */
export const EVENTS = {
  EXAM_STARTED: false, APP_RESTARTED: true, APP_OFFLINE: false, FINISHED: false,
  FOCUS_LOST: true, FORBIDDEN_APP: true, EXTRA_DISPLAY: true, EMERGENCY_EXIT: true, KEY_BLOCKED: false,
  PHONE_LINKED: false, PHONE_LEFT: true, PHONE_OFFLINE: false, PHONE_RETURNED: false,
  LOGIN_ELSEWHERE: false,
  LOCKED: false, UNLOCKED: false, PHONE_RESET: false, ENDED_BY_FACULTY: false, REOPENED: false,
} as const;
export type EventType = keyof typeof EVENTS;
export const APP_EVENTS = ["FOCUS_LOST", "FORBIDDEN_APP", "EXTRA_DISPLAY", "EMERGENCY_EXIT", "KEY_BLOCKED"] as const;

export type ExamState = "ACTIVE" | "WAITING_PHONE" | "PHONE_AWAY" | "APP_OFFLINE" | "LOCKED" | "ENDED";
type WithContest = ExamSession & { contest: Pick<Contest, "endTime" | "requirePhone" | "maxViolations"> };

const fresh = (d: Date | null) => !!d && Date.now() - d.getTime() < STALE_MS;

export function examState(s: WithContest): ExamState {
  if (s.endedAt || s.contest.endTime < new Date()) return "ENDED";
  if (s.lockedAt) return "LOCKED";
  if (!fresh(s.laptopSeenAt)) return "APP_OFFLINE";
  if (s.contest.requirePhone) {
    if (!s.phonePairedAt) return "WAITING_PHONE";
    if (s.phoneAwayAt || !fresh(s.phoneSeenAt)) return "PHONE_AWAY";
  }
  return "ACTIVE";
}

export const examView = (s: WithContest) => ({
  id: s.id, contestId: s.contestId, state: examState(s), startedAt: s.startedAt, endedAt: s.endedAt,
  lockReason: s.lockReason, violationCount: s.violationCount, maxViolations: s.contest.maxViolations,
  requirePhone: s.contest.requirePhone, laptopDevice: s.laptopDevice, phoneDevice: s.phoneDevice, endTime: s.contest.endTime,
});

// ───────────────────────────── App signature ─────────────────────────────

export const secureAppConfigured = () => !!env.SECURE_APP_KEY;

export function signatureValid(message: string, signature: string) {
  if (!env.SECURE_APP_KEY) return false;
  const expected = crypto.createHmac("sha256", env.SECURE_APP_KEY).update(message).digest();
  const given = Buffer.from(signature, "hex");
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

export async function familyOf(auth: AuthUser) {
  const s = await prisma.session.findUnique({ where: { id: auth.sid }, select: { familyId: true } });
  return s?.familyId ?? null;
}

// ───────────────────────────── Events ─────────────────────────────

/** Records an event. Violations are counted, and reaching the contest's limit locks the exam. */
export async function recordEvent(sessionId: string, type: EventType, source: "LAPTOP" | "PHONE" | "SERVER" | "FACULTY", detail?: string) {
  const violation = EVENTS[type];
  await prisma.proctorEvent.create({ data: { sessionId, type, source, violation, detail: detail?.slice(0, 300) } });
  if (!violation) return;
  const s = await prisma.examSession.update({
    where: { id: sessionId }, data: { violationCount: { increment: 1 } }, include: { contest: { select: { maxViolations: true } } },
  });
  if (s.violationCount >= s.contest.maxViolations) {
    const locked = await prisma.examSession.updateMany({
      where: { id: sessionId, lockedAt: null, endedAt: null },
      data: { lockedAt: new Date(), lockReason: `${s.violationCount} rule violations` },
    });
    if (locked.count) await prisma.proctorEvent.create({ data: { sessionId, type: "LOCKED", source: "SERVER", detail: `${s.violationCount} violations` } });
  }
}

/** Tells the student's open screens to refresh at once instead of at the next heartbeat. */
export const notify = (userId: string) => emitToUser(userId, "exam:update", {});

const seconds = (from: Date) => `${Math.round((Date.now() - from.getTime()) / 1000)} s`;

/** The phone reports that the exam screen is (or is not) in front. */
export async function phoneSignal(s: ExamSession, present: boolean, detail?: string) {
  if (present) {
    await prisma.examSession.update({ where: { id: s.id }, data: { phoneSeenAt: new Date(), phoneAwayAt: null } });
    if (s.phoneAwayAt) { await recordEvent(s.id, "PHONE_RETURNED", "PHONE", `away for ${seconds(s.phoneAwayAt)}`); notify(s.userId); }
    return;
  }
  // The condition makes repeated reports of one absence count once.
  const left = await prisma.examSession.updateMany({ where: { id: s.id, phoneAwayAt: null }, data: { phoneAwayAt: new Date() } });
  if (left.count) { await recordEvent(s.id, "PHONE_LEFT", "PHONE", detail); notify(s.userId); }
}

/** Called on every laptop heartbeat: notes gaps on either device. */
export async function laptopSignal(s: WithContest) {
  if (!fresh(s.laptopSeenAt)) await recordEvent(s.id, "APP_OFFLINE", "SERVER", `no contact for ${seconds(s.laptopSeenAt)}`);
  if (s.contest.requirePhone && s.phonePairedAt && !fresh(s.phoneSeenAt)) {
    const lost = await prisma.examSession.updateMany({ where: { id: s.id, phoneAwayAt: null }, data: { phoneAwayAt: s.phoneSeenAt ?? new Date() } });
    if (lost.count) await recordEvent(s.id, "PHONE_OFFLINE", "SERVER", "phone stopped responding");
  }
  return prisma.examSession.update({ where: { id: s.id }, data: { laptopSeenAt: new Date() }, include: { contest: true } });
}

// ───────────────────────────── Access control ─────────────────────────────

const REFUSAL: Record<Exclude<ExamState, "ACTIVE">, [string, string]> = {
  WAITING_PHONE: ["Link your phone to continue the exam", "EXAM_PHONE_REQUIRED"],
  PHONE_AWAY: ["Exam paused: open the exam screen on your phone", "EXAM_PHONE_AWAY"],
  APP_OFFLINE: ["The CodeCampus Secure app is not connected", "EXAM_APP_OFFLINE"],
  LOCKED: ["Your exam is locked. Ask the invigilator to unlock it.", "EXAM_LOCKED"],
  ENDED: ["You have finished this exam", "EXAM_ENDED"],
};
const refuse = (message: string, code: string) => new AppError(message, 403, code);

/** Secure contests running now that this student has joined, with their sitting (if started). */
const secureContests = (userId: string) => {
  const now = new Date();
  return prisma.contest.findMany({
    where: { secureMode: true, startTime: { lte: now }, endTime: { gte: now }, participants: { some: { userId } } },
    include: { problems: { select: { problemId: true } }, examSessions: { where: { userId } } },
  });
};

/** Sitting an exam right now: started, not finished. */
export async function activeExam(userId: string) {
  return prisma.examSession.findFirst({
    where: { userId, endedAt: null, contest: { secureMode: true, endTime: { gte: new Date() } } },
    include: { contest: true }, orderBy: { startedAt: "desc" },
  });
}

/**
 * Gate for reading, running or submitting a problem. Applies to students who joined a running
 * secure contest: its problems need a healthy exam session on this very login, and while the
 * exam is on, nothing else can be opened from any device.
 */
export async function assertExamAccess(auth: AuthUser | undefined, problemId: string | null) {
  if (!auth || auth.role === Role.ADMIN) return;
  for (const c of await secureContests(auth.id)) {
    const session = c.examSessions[0];
    const inContest = !!problemId && c.problems.some((p) => p.problemId === problemId);
    if (!inContest) {
      if (session && !session.endedAt) throw refuse("You are in an exam. Only its problems can be opened until you finish.", "EXAM_ACTIVE");
      continue;
    }
    if (!session) throw refuse("This is a secure exam. Open it in the CodeCampus Secure app.", "EXAM_APP_REQUIRED");
    const state = examState({ ...session, contest: c });
    if (state === "ENDED") throw refuse(...REFUSAL.ENDED);
    if ((await familyOf(auth)) !== session.laptopFamilyId) throw refuse("This exam is open on another device.", "EXAM_OTHER_DEVICE");
    if (state !== "ACTIVE") throw refuse(...REFUSAL[state]);
  }
}

/** Notes, chat, old solutions and AI help are closed on every device while an exam is on. */
export async function assertNotInExam(auth?: AuthUser) {
  if (auth && auth.role !== Role.ADMIN && (await activeExam(auth.id))) {
    throw refuse("This is not available during an exam.", "EXAM_ACTIVE");
  }
}

