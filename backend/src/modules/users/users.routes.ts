import { Router } from "express";
import { z } from "zod";
import { Prisma, Role } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { badRequest, conflict, ok, pageParams } from "../../lib/http";
import { parse } from "../../middlewares/validate";
import { requireAdmin } from "../../middlewares/auth";
import { revokeAllSessions } from "../auth/tokens";
import { email, password } from "../auth/auth.schema";
import { closeExpiredLogins } from "../auth/logins";
import { localTime, sendWorkbook } from "../../lib/excel";
import { hashPassword, publicUser } from "../auth/auth.service";
import { rebuildPracticeLeaderboard } from "../leaderboard/leaderboard.service";

const router = Router();
router.use(requireAdmin);

router.get("/", async (req, res) => {
  const { page, limit, skip } = pageParams(req.query, 25);
  const q = String(req.query.q ?? "").trim();
  const role = req.query.role === "ADMIN" || req.query.role === "STUDENT" ? (req.query.role as Role) : undefined;
  const where: Prisma.UserWhereInput = {
    ...(role ? { role } : {}),
    ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }, { rollNumber: { contains: q, mode: "insensitive" } }] } : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.user.findMany({
      where, skip, take: limit, orderBy: { createdAt: "desc" },
      select: { id: true, name: true, email: true, role: true, isActive: true, rollNumber: true, batch: true, createdAt: true,
        _count: { select: { solves: true, submissions: true } } },
    }),
    prisma.user.count({ where }),
  ]);
  ok(res, { rows, total, page, limit });
});

/** Distinct batches, for the contest editor and filters. */
router.get("/batches", async (_req, res) => {
  const rows = await prisma.user.groupBy({ by: ["batch"], where: { role: "STUDENT", batch: { not: null } }, _count: { _all: true }, orderBy: { batch: "asc" } });
  ok(res, rows.filter((r) => r.batch).map((r) => ({ batch: r.batch, students: r._count._all })));
});

// ───────────── Login history ─────────────

function loginFilter(query: Record<string, unknown>): Prisma.LoginActivityWhereInput {
  const q = String(query.q ?? "").trim();
  const batch = String(query.batch ?? "").trim();
  const day = /^\d{4}-\d{2}-\d{2}$/;
  const from = day.test(String(query.from)) ? new Date(`${query.from}T00:00:00+05:30`) : undefined; // the college's day
  const to = day.test(String(query.to)) ? new Date(new Date(`${query.to}T00:00:00+05:30`).getTime() + 86_400_000) : undefined;
  return {
    user: {
      role: query.role === "ADMIN" ? "ADMIN" : "STUDENT",
      ...(query.userId ? { id: String(query.userId) } : {}),
      ...(batch ? { batch } : {}),
      ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }, { rollNumber: { contains: q, mode: "insensitive" } }] } : {}),
    },
    ...(from || to ? { loginAt: { gte: from, lt: to } } : {}),
    ...(query.online === "true" ? { logoutAt: null } : {}),
  };
}
const loginSelect = {
  id: true, client: true, deviceType: true, deviceName: true, ip: true, loginAt: true, lastSeenAt: true, logoutAt: true, logoutReason: true,
  user: { select: { id: true, name: true, email: true, rollNumber: true, batch: true } },
} as const;

router.get("/logins", async (req, res) => {
  await closeExpiredLogins();
  const { page, limit, skip } = pageParams(req.query, 50);
  const where = loginFilter(req.query);
  const [rows, total] = await Promise.all([
    prisma.loginActivity.findMany({ where, select: loginSelect, orderBy: { loginAt: "desc" }, skip, take: limit }),
    prisma.loginActivity.count({ where }),
  ]);
  ok(res, { rows, total, page, limit });
});

router.get("/logins/export", async (req, res) => {
  await closeExpiredLogins();
  const rows = await prisma.loginActivity.findMany({ where: loginFilter(req.query), select: loginSelect, orderBy: { loginAt: "desc" }, take: 20_000 });
  await sendWorkbook(res, "login-history", [{
    name: "Logins",
    columns: [
      { header: "Roll no.", key: "roll" }, { header: "Name", key: "name", width: 24 }, { header: "E-mail", key: "email", width: 30 }, { header: "Batch", key: "batch" },
      { header: "Login time", key: "in", width: 24 }, { header: "Logout time", key: "out", width: 24 }, { header: "How it ended", key: "reason", width: 22 },
      { header: "Last active", key: "seen", width: 24 }, { header: "Device", key: "device", width: 30 }, { header: "Type", key: "type" }, { header: "IP address", key: "ip", width: 18 },
    ],
    rows: rows.map((r) => ({
      roll: r.user.rollNumber, name: r.user.name, email: r.user.email, batch: r.user.batch, in: localTime(r.loginAt), out: r.logoutAt ? localTime(r.logoutAt) : "Still signed in",
      reason: r.logoutReason, seen: localTime(r.lastSeenAt), device: r.deviceName, type: r.deviceType, ip: r.ip,
    })),
  }]);
});

/** Admin creates an account (faculty or student) with an initial password. */
router.post("/", async (req, res) => {
  const body = parse(z.object({
    name: z.string().trim().min(2, "Name is required").max(80),
    email,
    password,
    role: z.nativeEnum(Role).default("STUDENT"),
    rollNumber: z.string().trim().max(40).optional(),
    batch: z.string().trim().max(40).optional(),
  }), req.body);
  if (await prisma.user.findUnique({ where: { email: body.email }, select: { id: true } })) {
    throw conflict("An account with this email already exists");
  }
  const user = await prisma.user.create({
    data: {
      name: body.name, email: body.email, role: body.role, passwordHash: await hashPassword(body.password),
      rollNumber: body.rollNumber || null, batch: body.batch || null,
    },
    select: publicUser,
  });
  ok(res, user, `${body.role === "ADMIN" ? "Faculty" : "Student"} account created`, 201);
});

/** Edit details or enable/disable an account. Disabling signs the user out everywhere. */
router.patch("/:id", async (req, res) => {
  const body = parse(z.object({
    name: z.string().trim().min(2).max(80).optional(),
    rollNumber: z.string().trim().max(40).nullable().optional(),
    batch: z.string().trim().max(40).nullable().optional(),
    isActive: z.boolean().optional(),
  }), req.body);
  const id = String(req.params.id);
  if (body.isActive === false && id === req.auth!.id) throw badRequest("You cannot disable your own account");
  const user = await prisma.user.update({ where: { id }, data: body, select: publicUser });
  if (body.isActive === false) await revokeAllSessions(id, "ACCOUNT_CHANGED");
  if (body.isActive !== undefined) await rebuildPracticeLeaderboard();
  ok(res, user, body.isActive === false ? "Account disabled" : body.isActive ? "Account enabled" : "User updated");
});

/** Set a new password for a user (there is no e-mail reset). Signs the user out everywhere. */
router.post("/:id/password", async (req, res) => {
  const { newPassword } = parse(z.object({ newPassword: password }), req.body);
  const id = String(req.params.id);
  await prisma.user.update({ where: { id }, data: { passwordHash: await hashPassword(newPassword) } });
  await revokeAllSessions(id, "PASSWORD_CHANGED");
  ok(res, null, "Password reset. The user has been signed out of all devices.");
});

router.patch("/:id/role", async (req, res) => {
  const { role } = parse(z.object({ role: z.nativeEnum(Role) }), req.body);
  const id = String(req.params.id);
  if (id === req.auth!.id) throw badRequest("You cannot change your own role");
  const user = await prisma.user.update({ where: { id }, data: { role }, select: { id: true, role: true } });
  await revokeAllSessions(id, "ACCOUNT_CHANGED"); // force re-login so the new role takes effect immediately
  await rebuildPracticeLeaderboard();
  ok(res, user, `Role changed to ${role}`);
});

export default router;
