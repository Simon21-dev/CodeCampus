import crypto from "crypto";
import { Router } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { prisma } from "../../lib/prisma";
import { env } from "../../config/env";
import { AppError, badRequest, notFound, ok } from "../../lib/http";
import { mailEnabled, sendMail } from "../../lib/mailer";
import { parse } from "../../middlewares/validate";
import { requireAuth } from "../../middlewares/auth";
import * as svc from "./auth.service";
import * as schema from "./auth.schema";
import { endSession, revokeAllSessions, rotateSession, startSession } from "./tokens";
import { endSessions } from "./logins";
import { ssoEnabled, ssoFinish, ssoStart } from "./sso";
import { aiEnabled } from "../ai/ai.routes";

const router = Router();

// Brute-force protection on credential endpoints (in-memory store; fine for one API instance).
const limited = (message: string) => ({ Success: false, Message: message, Data: null, Errors: { code: "RATE_LIMITED" } });

// A whole class shares one public address (college Wi-Fi), and each student signs in twice for an
// exam. So the address alone gets a generous limit, and guessing passwords is limited per account.
const authLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 1000, standardHeaders: true, legacyHeaders: false,
  message: limited("Too many attempts from this network, try again later") });
const guessLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 10, skipSuccessfulRequests: true, standardHeaders: true, legacyHeaders: false,
  keyGenerator: (req) => `${ipKeyGenerator(req.ip ?? "")}|${String(req.body?.email ?? "").trim().toLowerCase().slice(0, 200)}`,
  message: limited("Too many wrong passwords for this account. Try again in 15 minutes.") });
const adminLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 50, skipSuccessfulRequests: true, standardHeaders: true, legacyHeaders: false,
  message: limited("Too many attempts, try again in 15 minutes") });
const mailLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 5, standardHeaders: true, legacyHeaders: false,
  keyGenerator: (req) => String(req.body?.email ?? "").trim().toLowerCase().slice(0, 200),
  message: limited("A link was already requested several times. Check your inbox, or try again later.") });

/** Which optional features this server has switched on, so the UI only offers those. */
router.get("/config", (_req, res) => {
  ok(res, { passwordReset: mailEnabled(), sso: ssoEnabled() ? { label: env.SSO_LABEL } : null, ai: aiEnabled() });
});

// ───────────── Password reset by e-mail ─────────────

const RESET_TTL_MS = 30 * 60_000;
const sha256 = (v: string) => crypto.createHash("sha256").update(v).digest("hex");

/** Always answers the same way, so it cannot be used to find out who has an account. */
router.post("/forgot-password", authLimiter, mailLimiter, async (req, res) => {
  const { email } = parse(schema.forgotSchema, req.body);
  if (!mailEnabled()) throw new AppError("Password reset by e-mail is not set up. Ask your faculty to reset it.", 503, "MAIL_OFF");
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true, name: true, isActive: true } });
  if (user?.isActive) {
    const token = crypto.randomBytes(32).toString("base64url");
    await prisma.passwordReset.create({ data: { userId: user.id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + RESET_TTL_MS) } });
    // Not awaited: the reply must not take longer for real accounts.
    sendMail(email, "Reset your CodeCampus password",
      `Hello ${user.name},\n\nOpen this link within 30 minutes to choose a new password:\n${env.FRONTEND_URL.replace(/\/$/, "")}/reset-password?token=${token}\n\nIf you did not ask for this, ignore this e-mail; your password stays the same.\n`,
    ).catch((e) => console.error("[mail]", e.message));
  }
  ok(res, null, "If an account exists for this address, a reset link is on its way.");
});

router.post("/reset-password", authLimiter, async (req, res) => {
  const { token, newPassword } = parse(schema.resetSchema, req.body);
  const passwordHash = await svc.hashPassword(newPassword);
  const reset = await prisma.passwordReset.findUnique({ where: { tokenHash: sha256(token) } });
  // Claiming the token in one conditional update makes it single-use even for parallel requests.
  const claimed = reset && (await prisma.passwordReset.updateMany({ where: { id: reset.id, usedAt: null, expiresAt: { gt: new Date() } }, data: { usedAt: new Date() } })).count;
  if (!reset || !claimed) throw badRequest("This link has expired or was already used. Ask for a new one.");
  await prisma.user.update({ where: { id: reset.userId }, data: { passwordHash } });
  await prisma.passwordReset.updateMany({ where: { userId: reset.userId, usedAt: null }, data: { usedAt: new Date() } });
  await revokeAllSessions(reset.userId, "PASSWORD_CHANGED");
  ok(res, null, "Password changed. You can sign in now.");
});

// ───────────── College single sign-on ─────────────

const SSO_COOKIE = "cc_sso";
const ssoCookie = { httpOnly: true, secure: env.COOKIE_SECURE, sameSite: "lax", path: "/api/v1/auth/sso" } as const;

router.get("/sso/start", authLimiter, async (_req, res) => {
  if (!ssoEnabled()) throw notFound("Single sign-on is not set up on this server");
  const { url, state } = await ssoStart();
  res.cookie(SSO_COOKIE, state, { ...ssoCookie, maxAge: 600_000 });
  res.redirect(url);
});

router.get("/sso/callback", authLimiter, async (req, res) => {
  const home = env.FRONTEND_URL.replace(/\/$/, "");
  try {
    const state = String(req.query.state ?? "");
    if (!ssoEnabled() || !state || state !== req.cookies?.[SSO_COOKIE]) throw badRequest("Please start the sign-in again");
    res.clearCookie(SSO_COOKIE, ssoCookie);
    if (!req.query.code) throw badRequest("The college sign-in was cancelled");
    const user = await ssoFinish(String(req.query.code), state);
    await startSession(req, res, user);
    res.redirect(`${home}${user.role === "ADMIN" ? "/admin" : "/"}`);
  } catch (e) {
    if (!(e instanceof AppError)) console.error("[sso]", e);
    res.redirect(`${home}/login?error=${encodeURIComponent(e instanceof AppError ? e.message : "The college sign-in failed. Please try again.")}`);
  }
});

/** Student self-registration: the account is created in the database and signed in at once. */
router.post("/signup", authLimiter, async (req, res) => {
  const body = parse(schema.signupSchema, req.body);
  const user = await svc.signup(body);
  await startSession(req, res, user);
  ok(res, user, "Account created", 201);
});

/** Student portal login: only STUDENT accounts are accepted. */
router.post("/student/login", authLimiter, guessLimiter, async (req, res) => {
  const { email, password } = parse(schema.loginSchema, req.body);
  const user = await svc.login(email, password, "student");
  await startSession(req, res, user);
  ok(res, await prisma.user.findUnique({ where: { id: user.id }, select: svc.publicUser }), "Logged in");
});

/** Faculty/admin portal login: only ADMIN accounts are accepted, with a stricter rate limit. */
router.post("/admin/login", adminLimiter, guessLimiter, async (req, res) => {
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
  await endSession(req, res); // first, so this device is recorded as a normal logout
  await revokeAllSessions(req.auth!.id, "SIGNED_OUT_REMOTELY");
  ok(res, null, "Logged out from all devices");
});

router.get("/me", requireAuth, async (req, res) => {
  const me = await prisma.user.findUnique({ where: { id: req.auth!.id }, select: svc.publicUser });
  if (!me) throw notFound("User not found");
  ok(res, me);
});

router.patch("/me", requireAuth, async (req, res) => {
  const body = parse(schema.profileSchema, req.body);
  if (body.batch !== undefined && req.auth!.role === "STUDENT") {
    // Batch decides which tests a student may sit, so once set only faculty can change it.
    const { batch } = await prisma.user.findUniqueOrThrow({ where: { id: req.auth!.id }, select: { batch: true } });
    if (batch && (body.batch || null) !== batch) throw badRequest("Ask your faculty to change your batch");
  }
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
  await endSessions({ familyId: s.familyId }, "SIGNED_OUT_REMOTELY");
  ok(res, null, "Session revoked");
});

router.put("/change-password", requireAuth, async (req, res) => {
  const { currentPassword, newPassword } = parse(schema.changePasswordSchema, req.body);
  await svc.changePassword(req.auth!.id, currentPassword, newPassword);
  // Keep this device signed in, sign out the others.
  const current = await prisma.session.findUnique({ where: { id: req.auth!.sid }, select: { familyId: true } });
  await endSessions({ userId: req.auth!.id, NOT: { familyId: current?.familyId ?? "" } }, "PASSWORD_CHANGED");
  ok(res, null, "Password changed. Other devices were signed out.");
});

export default router;
