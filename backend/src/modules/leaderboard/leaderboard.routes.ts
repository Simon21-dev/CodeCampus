import { Router } from "express";
import { ok, pageParams } from "../../lib/http";
import { optionalAuth, requireAdmin } from "../../middlewares/auth";
import { getPracticeLeaderboard, rebuildPracticeLeaderboard } from "./leaderboard.service";

const router = Router();

router.get("/", optionalAuth, async (req, res) => {
  const { page, limit } = pageParams(req.query, 25, 100);
  ok(res, await getPracticeLeaderboard(page, limit, req.auth?.id));
});

router.post("/rebuild", requireAdmin, async (_req, res) => {
  const n = await rebuildPracticeLeaderboard();
  ok(res, { users: n }, "Leaderboard rebuilt from the database");
});

export default router;
