import bcrypt from "bcryptjs";
import { Role } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { AppError, badRequest, conflict, unauthorized } from "../../lib/http";

/**
 * Credential authentication against the users table.
 * Passwords are stored only as bcrypt hashes (cost 10). There is no e-mail step: an account
 * is usable as soon as it is created. Students sign up themselves; faculty/admin accounts
 * are created by an existing admin (or the ADMIN_EMAIL account on first start).
 */

const BCRYPT_ROUNDS = 10;
/** Compared against for unknown e-mails so login timing does not reveal which accounts exist. */
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", BCRYPT_ROUNDS);

export const hashPassword = (plain: string) => bcrypt.hash(plain, BCRYPT_ROUNDS);

export const publicUser = {
  id: true, email: true, name: true, role: true, isActive: true,
  avatarUrl: true, rollNumber: true, batch: true, createdAt: true,
} as const;

export type Portal = "student" | "admin";
const PORTAL_ROLE: Record<Portal, Role> = { student: "STUDENT", admin: "ADMIN" };

export async function signup(input: { name: string; email: string; password: string; rollNumber?: string; batch?: string }) {
  const existing = await prisma.user.findUnique({ where: { email: input.email }, select: { id: true } });
  if (existing) throw conflict("An account with this email already exists. Please log in.");
  // Public sign-up always creates STUDENT accounts, whatever the request body says.
  return prisma.user.create({
    data: {
      name: input.name, email: input.email, role: "STUDENT",
      passwordHash: await hashPassword(input.password),
      rollNumber: input.rollNumber || null, batch: input.batch || null,
    },
    select: publicUser,
  });
}

/**
 * Checks e-mail + password, then that the account belongs to the portal being used:
 * the student login only accepts STUDENT accounts and the faculty login only ADMIN accounts.
 */
export async function login(email: string, password: string, portal: Portal) {
  const user = await prisma.user.findUnique({ where: { email } });
  // Always run bcrypt so response time does not reveal whether the e-mail exists.
  const valid = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !valid) throw unauthorized("Invalid email or password", "BAD_CREDENTIALS");
  if (!user.isActive) throw new AppError("This account has been disabled. Contact your faculty administrator.", 403, "ACCOUNT_DISABLED");

  if (user.role !== PORTAL_ROLE[portal]) {
    throw new AppError(
      portal === "student"
        ? "This is a faculty account. Please use the Faculty login."
        : "This is not a faculty account. Students should use the Student login.",
      403,
      "WRONG_PORTAL",
    );
  }
  return user;
}

export async function changePassword(userId: string, current: string, next: string) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (!(await bcrypt.compare(current, user.passwordHash))) throw badRequest("Current password is incorrect");
  if (current === next) throw badRequest("New password must be different from the current one");
  await prisma.user.update({ where: { id: userId }, data: { passwordHash: await hashPassword(next) } });
}
