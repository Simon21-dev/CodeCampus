import http from "http";
import bcrypt from "bcryptjs";
import { env } from "./config/env";
import { createApp } from "./app";
import { createSocketServer } from "./socket";
import { prisma } from "./lib/prisma";
import { redis } from "./lib/redis";
import { closeExpiredLogins } from "./modules/auth/logins";
import { connectRabbit } from "./lib/rabbitmq";
import { startResultConsumer } from "./modules/judge/judge.service";

/** Make sure the configured faculty/admin account exists (idempotent). */
async function ensureAdmin() {
  if (!env.ADMIN_EMAIL || !env.ADMIN_PASSWORD) return;
  const email = env.ADMIN_EMAIL.toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    if (existing.role !== "ADMIN") await prisma.user.update({ where: { id: existing.id }, data: { role: "ADMIN", isActive: true } });
    return;
  }
  await prisma.user.create({
    data: { email, name: "Faculty Admin", role: "ADMIN", passwordHash: await bcrypt.hash(env.ADMIN_PASSWORD, 10) },
  });
  console.log(`👤 Admin account created: ${email}`);
}

async function main() {
  await prisma.$connect();
  await ensureAdmin();
  // Housekeeping: drop long-expired sessions so the table does not grow forever.
  await closeExpiredLogins();
  await prisma.session.deleteMany({ where: { expiresAt: { lt: new Date(Date.now() - 7 * 86_400_000) } } });

  const app = createApp();
  const server = http.createServer(app);
  createSocketServer(server);

  server.listen(env.PORT, () => console.log(`🚀 CodeCampus API on http://localhost:${env.PORT}  (health: /api/health)`));

  await startResultConsumer();
  await connectRabbit();

  const shutdown = async () => {
    console.log("Shutting down…");
    server.close();
    await prisma.$disconnect().catch(() => undefined);
    redis.disconnect();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((e) => {
  console.error("Fatal startup error:", e);
  process.exit(1);
});
