import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { prisma } from "../../lib/prisma";
import { notFound, ok } from "../../lib/http";
import { parse } from "../../middlewares/validate";
import { requireAuth } from "../../middlewares/auth";
import * as svc from "./auth.service";
import * as schema from "./auth.schema";
import { endSession, revokeAllSessions, rotateSession, startSession } from "./tokens";

const router = Router();

// Brute-force protection on credential endpoints (in-memory store; fine for one API instance).
const authLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 30, standardHeaders: true, legacyHeaders: false,
  message: { Success: false, Message: "Too many attempts, try again later", Data: null, Errors: { code: "RATE_LIMITED" } } });
const adminLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 10, standardHeaders: true, legacyHeaders: false,
  message: { Success: false, Message: "Too many attempts, try again in 15 minutes", Data: null, Errors: { code: "RATE_LIMITED" } } });

/** Student self-registration: the account is created in the database and signed in at once. */
router.post("/signup", authLimiter, async (req, res) => {
  const body = parse(schema.signupSchema, req.body);
  const user = await svc.signup(body);
  await startSession(req, res, user);
  ok(res, user, "Account created", 201);
});

/** Student portal login: only STUDENT accounts are accepted. */
router.post("/student/login", authLimiter, async (req, res) => {
  const { email, password } = parse(schema.loginSchema, req.body);
  const user = await svc.login(email, password, "student");
  await startSession(req, res, user);
  ok(res, await prisma.user.findUnique({ where: { id: user.id }, select: svc.publicUser }), "Logged in");
});

/** Faculty/admin portal login: only ADMIN accounts are accepted, with a stricter rate limit. */
router.post("/admin/login", adminLimiter, async (req, res) => {
  const { email, password } = parse(schema.loginSchema, req.body);
  const user = await svc.login(email, password, "admin");
  await startSession(req, res, user);
  ok(res, await prisma.user.findUnique({ where: { id: user.id }, select: svc.publicUser }), "Logged in");
});

/** Rotates the refresh token and issues a new access token. Called by the client on 401. */
router.post("/refresh", async (req, res) => {
  const user = await rotateSession(req, res);
  ok(res, { id: user.id, role: user.role }, "Session refreshed");
});

router.post("/logout", async (req, res) => {
  await endSession(req, res);
  ok(res, null, "Logged out");
});

router.post("/logout-all", requireAuth, async (req, res) => {
  await revokeAllSessions(req.auth!.id);
  await endSession(req, res);
  ok(res, null, "Logged out from all devices");
});

router.get("/me", requireAuth, async (req, res) => {
  const me = await prisma.user.findUnique({ where: { id: req.auth!.id }, select: svc.publicUser });
  if (!me) throw notFound("User not found");
  ok(res, me);
});

router.patch("/me", requireAuth, async (req, res) => {
  const body = parse(schema.profileSchema, req.body);
  const me = await prisma.user.update({ where: { id: req.auth!.id }, data: body, select: svc.publicUser });
  ok(res, me, "Profile updated");
});

/** Active sessions (devices) for the current user. */
router.get("/sessions", requireAuth, async (req, res) => {
  const sessions = await prisma.session.findMany({
    where: { userId: req.auth!.id, revokedAt: null, expiresAt: { gt: new Date() } },
    select: { id: true, userAgent: true, ip: true, createdAt: true, lastUsedAt: true, expiresAt: true, familyId: true },
    orderBy: { createdAt: "desc" },
  });
  const current = await prisma.session.findUnique({ where: { id: req.auth!.sid }, select: { familyId: true } });
  ok(res, sessions.map(({ familyId, ...s }) => ({ ...s, current: familyId === current?.familyId })));
});

router.delete("/sessions/:id", requireAuth, async (req, res) => {
  const s = await prisma.session.findFirst({ where: { id: String(req.params.id), userId: req.auth!.id } });
  if (!s) throw notFound("Session not found");
  await prisma.session.updateMany({ where: { familyId: s.familyId, revokedAt: null }, data: { revokedAt: new Date() } });
  ok(res, null, "Session revoked");
});

router.put("/change-password", requireAuth, async (req, res) => {
  const { currentPassword, newPassword } = parse(schema.changePasswordSchema, req.body);
  await svc.changePassword(req.auth!.id, currentPassword, newPassword);
  // Keep this device signed in, sign out the others.
  const current = await prisma.session.findUnique({ where: { id: req.auth!.sid }, select: { familyId: true } });
  await prisma.session.updateMany({
    where: { userId: req.auth!.id, revokedAt: null, NOT: { familyId: current?.familyId ?? "" } },
    data: { revokedAt: new Date() },
  });
  ok(res, null, "Password changed. Other devices were signed out.");
});

export default router;
