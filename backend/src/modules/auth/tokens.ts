/**
 * Session & token management.
 *
 * Design (fixes the session problems of the original skeleton):
 *  - Access token: short-lived JWT (15 min) in an httpOnly cookie. Stateless, verified by every route.
 *  - Refresh token: 256-bit opaque random string in an httpOnly cookie scoped to /api/v1/auth,
 *    so it is only ever sent to the refresh/logout endpoints. Only its SHA-256 hash is stored
 *    in the `Session` table, so a database leak does not leak usable tokens.
 *  - Rotation: every refresh issues a new refresh token and marks the old row as replaced.
 *  - Reuse detection: presenting a token that was already rotated (outside a short grace
 *    window for parallel tabs) revokes the whole token family — the standard defence
 *    against stolen refresh tokens.
 *  - Logout revokes the session server-side (the original only cleared cookies, so a copied
 *    token stayed valid for 15 days). "Log out everywhere" revokes every session.
 *  - Role is re-read from the database on refresh, so promotions/demotions apply within
 *    one access-token lifetime instead of up to 15 days.
 *  - Only the auth module issues tokens. Other modules only verify access tokens (the original
 *    duplicated refresh logic into every microservice, which raced and double-sent responses).
 */
import crypto from "crypto";
import jwt from "jsonwebtoken";
import { CookieOptions, Request, Response } from "express";
import { Role } from "@prisma/client";
import { env } from "../../config/env";
import { prisma } from "../../lib/prisma";
import { unauthorized } from "../../lib/http";

export const ACCESS_COOKIE = "cc_access";
export const REFRESH_COOKIE = "cc_refresh";
const REFRESH_PATH = "/api/v1/auth";
/** Parallel refreshes (two tabs) within this window are not treated as token theft. */
const ROTATION_GRACE_MS = 30_000;

export interface AccessPayload {
  sub: string;
  role: Role;
  sid: string; // session id, lets us show "this device" in the sessions list
}

const baseCookie = (): CookieOptions => ({
  httpOnly: true,
  secure: env.COOKIE_SECURE,
  sameSite: "lax",
  domain: env.COOKIE_DOMAIN || undefined,
});

const sha256 = (v: string) => crypto.createHash("sha256").update(v).digest("hex");

export function signAccessToken(payload: AccessPayload) {
  return jwt.sign(payload, env.ACCESS_TOKEN_SECRET, { expiresIn: `${env.ACCESS_TOKEN_TTL_MIN}m`, issuer: "codecampus" });
}

export function verifyAccessToken(token: string): AccessPayload {
  return jwt.verify(token, env.ACCESS_TOKEN_SECRET, { issuer: "codecampus" }) as AccessPayload;
}

function setAccessCookie(res: Response, token: string) {
  res.cookie(ACCESS_COOKIE, token, { ...baseCookie(), path: "/", maxAge: env.ACCESS_TOKEN_TTL_MIN * 60_000 });
}

function setRefreshCookie(res: Response, token: string) {
  res.cookie(REFRESH_COOKIE, token, { ...baseCookie(), path: REFRESH_PATH, maxAge: env.REFRESH_TOKEN_TTL_DAYS * 86_400_000 });
}

export function clearAuthCookies(res: Response) {
  res.clearCookie(ACCESS_COOKIE, { ...baseCookie(), path: "/" });
  res.clearCookie(REFRESH_COOKIE, { ...baseCookie(), path: REFRESH_PATH });
}

function clientMeta(req: Request) {
  return {
    userAgent: (req.headers["user-agent"] ?? "").slice(0, 300) || null,
    ip: (req.ip ?? "").slice(0, 64) || null,
  };
}

/** Create a brand-new session (login or sign-up) and set both cookies. */
export async function startSession(req: Request, res: Response, user: { id: string; role: Role }) {
  const raw = crypto.randomBytes(32).toString("base64url");
  const session = await prisma.session.create({
    data: {
      userId: user.id,
      familyId: crypto.randomUUID(),
      tokenHash: sha256(raw),
      expiresAt: new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 86_400_000),
      ...clientMeta(req),
    },
  });
  setRefreshCookie(res, raw);
  setAccessCookie(res, signAccessToken({ sub: user.id, role: user.role, sid: session.id }));
  return session;
}

/** Exchange a refresh token for a new access + refresh token pair. */
export async function rotateSession(req: Request, res: Response) {
  const raw = req.cookies?.[REFRESH_COOKIE];
  if (!raw) throw unauthorized("No refresh token", "NO_REFRESH_TOKEN");

  const session = await prisma.session.findUnique({
    where: { tokenHash: sha256(raw) },
    include: { user: { select: { id: true, role: true, isActive: true } } },
  });

  if (!session || session.expiresAt < new Date()) {
    clearAuthCookies(res);
    throw unauthorized("Session expired, please log in again", "SESSION_EXPIRED");
  }

  if (session.revokedAt) {
    const rotatedRecently =
      session.replacedBy && Date.now() - session.revokedAt.getTime() < ROTATION_GRACE_MS;
    // The grace path only applies while the successor session is still alive; after a
    // logout (which revokes the successor too) an old token must not work at all.
    const familyAlive = rotatedRecently
      ? (await prisma.session.count({ where: { familyId: session.familyId, revokedAt: null } })) > 0
      : false;
    if (familyAlive) {
      // A parallel request already rotated this token; the browser has (or is about to
      // receive) the new refresh cookie. Hand out an access token only.
      setAccessCookie(res, signAccessToken({ sub: session.user.id, role: session.user.role, sid: session.replacedBy! }));
      return session.user;
    }
    // Reuse of a rotated/revoked token: assume theft, kill the whole family.
    await prisma.session.updateMany({
      where: { familyId: session.familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    clearAuthCookies(res);
    throw unauthorized("Session was revoked, please log in again", "SESSION_REVOKED");
  }

  if (!session.user.isActive) {
    await prisma.session.updateMany({ where: { userId: session.userId, revokedAt: null }, data: { revokedAt: new Date() } });
    clearAuthCookies(res);
    throw unauthorized("This account has been disabled", "ACCOUNT_DISABLED");
  }

  const nextRaw = crypto.randomBytes(32).toString("base64url");
  const next = await prisma.$transaction(async (tx) => {
    const created = await tx.session.create({
      data: {
        userId: session.userId,
        familyId: session.familyId,
        tokenHash: sha256(nextRaw),
        expiresAt: session.expiresAt, // absolute lifetime is not extended by rotation
        ...clientMeta(req),
      },
    });
    await tx.session.update({
      where: { id: session.id },
      data: { revokedAt: new Date(), replacedBy: created.id, lastUsedAt: new Date() },
    });
    return created;
  });

  setRefreshCookie(res, nextRaw);
  setAccessCookie(res, signAccessToken({ sub: session.user.id, role: session.user.role, sid: next.id }));
  return session.user;
}

/** Revoke the session behind the current refresh cookie (logout on this device). */
export async function endSession(req: Request, res: Response) {
  const raw = req.cookies?.[REFRESH_COOKIE];
  if (raw) {
    const s = await prisma.session.findUnique({ where: { tokenHash: sha256(raw) } });
    if (s) {
      await prisma.session.updateMany({ where: { familyId: s.familyId, revokedAt: null }, data: { revokedAt: new Date() } });
    }
  }
  clearAuthCookies(res);
}

export async function revokeAllSessions(userId: string) {
  await prisma.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
}
