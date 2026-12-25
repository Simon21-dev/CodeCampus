import { execSync } from "child_process";
import path from "path";
import "./env";

/** Bring the test database up to date with the real migrations. */
export default function globalSetup() {
  try {
    execSync("npx prisma migrate deploy", { cwd: path.join(__dirname, ".."), env: process.env, stdio: "pipe" });
  } catch (e) {
    const { stdout, stderr } = e as { stdout?: Buffer; stderr?: Buffer };
    throw new Error(`Could not prepare the test database. Is it running? Try: npm run test:services\n${stdout ?? ""}${stderr ?? ""}`);
  }
}
