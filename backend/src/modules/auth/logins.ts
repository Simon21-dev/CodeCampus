/** Login history: when each student signed in and out, and on which device. */
import { Prisma } from "@prisma/client";
import type { Request } from "express";
import { describeDevice } from "../../lib/device";
import { prisma } from "../../lib/prisma";

export type LogoutReason = "LOGOUT" | "SIGNED_OUT_REMOTELY" | "PASSWORD_CHANGED" | "ACCOUNT_CHANGED" | "TOKEN_REUSE" | "EXPIRED";

export async function recordLogin(req: Request, userId: string, familyId: string) {
  const ua = (req.headers["user-agent"] ?? "").slice(0, 300);
  const device = describeDevice(ua);
  await prisma.loginActivity.create({ data: { userId, familyId, ...device, userAgent: ua || null, ip: (req.ip ?? "").slice(0, 64) || null } });

  // A sign-in on one more device during an exam is worth a line in the exam log.
  const exam = await prisma.examSession.findFirst({
    where: { userId, endedAt: null, phonePairedAt: { not: null }, contest: { startTime: { lte: new Date() }, endTime: { gte: new Date() } } },
  });
  if (exam) await prisma.proctorEvent.create({ data: { sessionId: exam.id, type: "LOGIN_ELSEWHERE", source: "SERVER", detail: device.deviceName } });
}

/** Ends every matching live session and stamps the logout time on its login record. */
export async function endSessions(where: Prisma.SessionWhereInput, reason: LogoutReason) {
  const live = await prisma.session.findMany({ where: { ...where, revokedAt: null }, select: { familyId: true } });
  if (!live.length) return;
  const familyId = { in: [...new Set(live.map((s) => s.familyId))] };
  const now = new Date();
  await prisma.$transaction([
    prisma.session.updateMany({ where: { familyId, revokedAt: null }, data: { revokedAt: now } }),
    prisma.loginActivity.updateMany({ where: { familyId, logoutAt: null }, data: { logoutAt: now, logoutReason: reason } }),
  ]);
}

export const touchLogin = (familyId: string) =>
  prisma.loginActivity.updateMany({ where: { familyId, logoutAt: null }, data: { lastSeenAt: new Date() } });

/** Someone who just closes the browser never logs out: close the record when the session runs out. */
export const closeExpiredLogins = () => prisma.$executeRaw`
  UPDATE "LoginActivity" l SET "logoutAt" = s.expires, "logoutReason" = 'EXPIRED'
  FROM (SELECT "familyId", MAX("expiresAt") AS expires FROM "Session" GROUP BY "familyId") s
  WHERE l."familyId" = s."familyId" AND l."logoutAt" IS NULL AND s.expires < now() AT TIME ZONE 'UTC'`;
