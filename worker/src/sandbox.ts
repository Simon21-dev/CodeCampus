/**
 * Runs one job inside a throw-away Docker container.
 *
 * One container per submission (compile once, run every test inside it) instead of the
 * original one-container-per-test-case: ~10x less overhead for a 10-test problem.
 *
 * Isolation applied to every container:
 *   --network none                    no internet, no access to Postgres/Redis/RabbitMQ
 *   --memory / --memory-swap          hard RAM cap, no swap
 *   --cpus 1, --pids-limit 256        CPU share and fork-bomb protection
 *   --read-only + small tmpfs /tmp    root filesystem cannot be modified
 *   --cap-drop ALL, no-new-privileges no Linux capabilities, no setuid escalation
 *   --user 10001                      unprivileged user
 *   ulimit -f in the runner           output-size cap (8 MB per file)
 *   wall-clock kill switch            container force-removed if the whole job overruns
 * Hidden expected outputs never enter the container.
 */
import { spawn } from "child_process";
import fs from "fs/promises";
import path from "path";
import { config } from "./config";

export interface SandboxRun {
  exitCode: number | null;
  timedOut: boolean;
  dockerStderr: string;
}

export async function prepareJobDir(jobId: string) {
  const dir = path.join(config.jobsDir, jobId.replace(/[^A-Za-z0-9_-]/g, ""));
  await fs.rm(dir, { recursive: true, force: true });
  await fs.mkdir(path.join(dir, "in"), { recursive: true });
  return dir;
}

/** Container runs as uid 10001; the job directory must be writable by it. */
export async function openPermissions(dir: string) {
  await fs.chmod(dir, 0o777);
  await fs.chmod(path.join(dir, "in"), 0o755);
}

function docker(args: string[], timeoutMs = 30_000): Promise<{ code: number | null; stderr: string }> {
  return new Promise((resolve) => {
    const p = spawn("docker", args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    p.stderr.on("data", (d) => { if (stderr.length < 8000) stderr += d.toString(); });
    const t = setTimeout(() => p.kill("SIGKILL"), timeoutMs);
    p.on("close", (code) => { clearTimeout(t); resolve({ code, stderr }); });
    p.on("error", (err) => { clearTimeout(t); resolve({ code: -1, stderr: err.message }); });
  });
}

function isolationFlags(memoryMb: number) {
  return [
    "--network", "none",
    "--memory", `${memoryMb}m`, "--memory-swap", `${memoryMb}m`,
    "--cpus", String(config.cpusPerJob),
    "--pids-limit", "256",
    "--ulimit", "nofile=256:256",
    "--read-only",
    "--tmpfs", "/tmp:rw,exec,nosuid,size=64m",
    "--cap-drop", "ALL",
    "--security-opt", "no-new-privileges",
    "--user", "10001:10001",
  ];
}

export async function runContainer(opts: {
  name: string; dir: string; args: string[]; memoryMb: number; wallTimeoutMs: number;
}): Promise<SandboxRun> {
  const flags = isolationFlags(opts.memoryMb);

  if (config.sandboxIo === "bind") {
    return startAndWait(["run", "--rm", "--name", opts.name, ...flags,
      "-v", `${opts.dir}:/box:rw`, config.sandboxImage, ...opts.args], opts);
  }

  // copy mode: create → copy inputs in → start → copy outputs back → remove (with its volume)
  const created = await docker(["create", "--name", opts.name, ...flags,
    "-v", "/box", config.sandboxImage, ...opts.args]);
  if (created.code !== 0) return { exitCode: -1, timedOut: false, dockerStderr: created.stderr };
  try {
    const cpIn = await docker(["cp", `${opts.dir}/.`, `${opts.name}:/box`]);
    if (cpIn.code !== 0) return { exitCode: -1, timedOut: false, dockerStderr: cpIn.stderr };
    const run = await startAndWait(["start", "-a", opts.name], opts);
    // Copied back even after a wall-clock kill: the tests that finished keep their results.
    const cpOut = await docker(["cp", `${opts.name}:/box/.`, opts.dir]);
    if (cpOut.code !== 0 && !run.timedOut) return { ...run, exitCode: -1, dockerStderr: run.dockerStderr + cpOut.stderr };
    return run;
  } finally {
    await docker(["rm", "-f", "-v", opts.name]);
  }
}

function startAndWait(args: string[], opts: { name: string; wallTimeoutMs: number }): Promise<SandboxRun> {
  return new Promise((resolve) => {
    const proc = spawn("docker", args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    let timedOut = false;
    proc.stderr.on("data", (d) => { if (stderr.length < 8000) stderr += d.toString(); });

    const timer = setTimeout(() => {
      timedOut = true;
      spawn("docker", ["kill", opts.name], { stdio: "ignore" });
      if (config.sandboxIo === "bind") spawn("docker", ["rm", "-f", opts.name], { stdio: "ignore" });
      proc.kill("SIGKILL");
    }, opts.wallTimeoutMs);

    proc.on("close", (code) => { clearTimeout(timer); resolve({ exitCode: code, timedOut, dockerStderr: stderr }); });
    proc.on("error", (err) => { clearTimeout(timer); resolve({ exitCode: -1, timedOut, dockerStderr: err.message }); });
  });
}

export function dockerAvailable(): Promise<boolean> {
  return new Promise((resolve) => {
    const p = spawn("docker", ["image", "inspect", config.sandboxImage], { stdio: "ignore" });
    p.on("close", (c) => resolve(c === 0));
    p.on("error", () => resolve(false));
  });
}
