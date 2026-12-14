/**
 * CodeCampus judge worker.
 *   judge.jobs    (in)  ← API publishes submissions and runs
 *   judge.status  (out) → "picked up" notifications (UI shows "Running…")
 *   judge.results (out) → verdicts, consumed by the API
 * The worker has no database access; it only needs RabbitMQ and the Docker socket.
 * Scale horizontally by starting more workers; RabbitMQ distributes jobs between them.
 */
import amqplib from "amqplib";
import fs from "fs/promises";
import { config } from "./config";
import { judge } from "./judge";
import { dockerAvailable } from "./sandbox";
import type { JudgeJob, JudgeResult } from "./types";

const JOBS = "judge.jobs";
const RESULTS = "judge.results";
const STATUS = "judge.status";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function start() {
  await fs.mkdir(config.jobsDir, { recursive: true });
  if (!(await dockerAvailable())) {
    console.error(`❌ Sandbox image "${config.sandboxImage}" not found or Docker is not reachable.`);
    console.error("   Build it with: docker build -t codecampus-sandbox:latest worker/sandbox");
  }

  for (let attempt = 1; ; attempt++) {
    try {
      const conn = await amqplib.connect(config.rabbitUrl);
      const ch = await conn.createChannel();
      await ch.assertQueue(JOBS, { durable: true });
      await ch.assertQueue(RESULTS, { durable: true });
      await ch.assertQueue(STATUS, { durable: true });
      await ch.prefetch(config.concurrency); // at most N containers at once per worker

      conn.on("close", () => {
        console.warn("[worker] RabbitMQ connection closed; restarting consumer");
        setTimeout(() => start().catch(console.error), 2000);
      });
      conn.on("error", (e) => console.error("[worker]", e.message));

      await ch.consume(JOBS, async (msg) => {
        if (!msg) return;
        let job: JudgeJob;
        try {
          job = JSON.parse(msg.content.toString());
        } catch {
          ch.ack(msg); // malformed message: drop it
          return;
        }
        const started = Date.now();
        ch.sendToQueue(STATUS, Buffer.from(JSON.stringify({ jobId: job.jobId })), { persistent: false });
        let result: JudgeResult;
        try {
          result = await judge(job);
        } catch (e) {
          console.error(`[worker] job ${job.jobId} crashed:`, e);
          result = { jobId: job.jobId, kind: job.kind, verdict: "INTERNAL_ERROR", compileOutput: null, error: "Judge error",
            runtimeMs: 0, memoryKb: 0, passedCount: 0, totalCount: job.tests.length, tests: [] };
        }
        ch.sendToQueue(RESULTS, Buffer.from(JSON.stringify(result)), { persistent: true, contentType: "application/json" });
        ch.ack(msg);
        console.log(`[worker] ${job.kind} ${job.jobId} ${job.language} → ${result.verdict} (${result.passedCount}/${result.totalCount}) in ${Date.now() - started}ms`);
      });

      console.log(`✅ Judge worker ready (concurrency ${config.concurrency}, image ${config.sandboxImage}, jobs dir ${config.jobsDir})`);
      return;
    } catch (e) {
      const wait = Math.min(10_000, attempt * 1000);
      console.warn(`[worker] RabbitMQ connect failed (${(e as Error).message}); retry in ${wait}ms`);
      await sleep(wait);
    }
  }
}

start().catch((e) => { console.error(e); process.exit(1); });
