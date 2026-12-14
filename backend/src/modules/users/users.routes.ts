import { Router } from "express";
import { z } from "zod";
import { Prisma, Role } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { badRequest, conflict, ok, pageParams } from "../../lib/http";
import { parse } from "../../middlewares/validate";
import { requireAdmin } from "../../middlewares/auth";
import { revokeAllSessions } from "../auth/tokens";
import { email, password } from "../auth/auth.schema";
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
  if (body.isActive === false) await revokeAllSessions(id);
  if (body.isActive !== undefined) await rebuildPracticeLeaderboard();
  ok(res, user, body.isActive === false ? "Account disabled" : body.isActive ? "Account enabled" : "User updated");
});

/** Set a new password for a user (there is no e-mail reset). Signs the user out everywhere. */
router.post("/:id/password", async (req, res) => {
  const { newPassword } = parse(z.object({ newPassword: password }), req.body);
  const id = String(req.params.id);
  await prisma.user.update({ where: { id }, data: { passwordHash: await hashPassword(newPassword) } });
  await revokeAllSessions(id);
  ok(res, null, "Password reset. The user has been signed out of all devices.");
});

router.patch("/:id/role", async (req, res) => {
  const { role } = parse(z.object({ role: z.nativeEnum(Role) }), req.body);
  const id = String(req.params.id);
  if (id === req.auth!.id) throw badRequest("You cannot change your own role");
  const user = await prisma.user.update({ where: { id }, data: { role }, select: { id: true, role: true } });
  await revokeAllSessions(id); // force re-login so the new role takes effect immediately
  await rebuildPracticeLeaderboard();
  ok(res, user, `Role changed to ${role}`);
});

export default router;
