import express from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import helmet from "helmet";
import { env } from "./config/env";
import { prisma } from "./lib/prisma";
import { redis } from "./lib/redis";
import { rabbitReady } from "./lib/rabbitmq";
import { errorHandler, notFoundHandler } from "./middlewares/error";
import authRoutes from "./modules/auth/auth.routes";
import problemRoutes from "./modules/problems/problems.routes";
import submissionRoutes from "./modules/submissions/submissions.routes";
import contestRoutes from "./modules/contests/contests.routes";
import discussionRoutes from "./modules/discussions/discussions.routes";
import leaderboardRoutes from "./modules/leaderboard/leaderboard.routes";
import workspaceRoutes from "./modules/workspace/workspace.routes";
import analyticsRoutes from "./modules/analytics/analytics.routes";
import userRoutes from "./modules/users/users.routes";
import proctorRoutes from "./modules/proctor/proctor.routes";
import aiRoutes from "./modules/ai/ai.routes";

export function createApp() {
  const app = express();
  app.set("trust proxy", 1); // behind nginx / Vite proxy: req.ip and rate limits use the real client IP
  app.use(helmet());
  app.use(cors({ origin: env.FRONTEND_URL, credentials: true }));
  app.use(express.json({ limit: "12mb" })); // problems with large hidden test cases
  app.use(cookieParser());

  app.get("/api/health", async (_req, res) => {
    const [db, cache] = await Promise.all([
      prisma.$queryRaw`SELECT 1`.then(() => "up").catch(() => "down"),
      redis.ping().then(() => "up").catch(() => "down"),
    ]);
    const queue = rabbitReady() ? "up" : "down";
    const healthy = db === "up" && cache === "up" && queue === "up";
    res.status(healthy ? 200 : 503).json({ status: healthy ? "ok" : "degraded", db, redis: cache, rabbitmq: queue, time: new Date().toISOString() });
  });

  const v1 = express.Router();
  v1.use("/auth", authRoutes);
  v1.use("/problems", problemRoutes);
  v1.use("/submissions", submissionRoutes);
  v1.use("/contests", contestRoutes);
  v1.use("/discussions", discussionRoutes);
  v1.use("/leaderboard", leaderboardRoutes);
  v1.use("/workspace", workspaceRoutes);
  v1.use("/analytics", analyticsRoutes);
  v1.use("/users", userRoutes);
  v1.use("/proctor", proctorRoutes);
  v1.use("/ai", aiRoutes);
  app.use("/api/v1", v1);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
