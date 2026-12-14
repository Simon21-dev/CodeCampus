import "dotenv/config";
import os from "os";
import path from "path";

export const config = {
  rabbitUrl: process.env.RABBITMQ_URL ?? "amqp://guest:guest@localhost:5672",
  sandboxImage: process.env.SANDBOX_IMAGE ?? "codecampus-sandbox:latest",
  /** Must be the same absolute path on the Docker host and inside the worker container. */
  jobsDir: path.resolve(process.env.JOBS_DIR ?? path.join(os.tmpdir(), "codecampus-jobs")),
  /** Containers judged in parallel. Each one gets cpusPerJob CPUs and up to ~512 MB RAM. */
  concurrency: Math.max(1, Number(process.env.WORKER_CONCURRENCY ?? 2)),
  cpusPerJob: Number(process.env.CPUS_PER_JOB ?? 1),
  /**
   * How job files reach the sandbox:
   *  - "copy" (default): `docker cp` into an anonymous volume. Works everywhere, including
   *    when the worker itself runs in a container (docker-compose, Docker Desktop on Windows/macOS).
   *  - "bind": bind-mount the job directory. Slightly faster, but JOBS_DIR must be the same
   *    absolute path on the Docker host and in the worker.
   */
  sandboxIo: process.env.SANDBOX_IO === "bind" ? "bind" : "copy",
  keepJobDirs: process.env.KEEP_JOB_DIRS === "true",
};
