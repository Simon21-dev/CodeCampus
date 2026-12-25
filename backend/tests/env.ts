/**
 * Test configuration. Set before any app code loads, so backend/.env cannot override it.
 * The suite empties its database between tests, so it refuses to run against anything
 * that is not clearly a test database.
 */
const databaseUrl = process.env.TEST_DATABASE_URL ?? "postgresql://postgres:postgres@localhost:5433/codecampus_test";
const redisUrl = process.env.TEST_REDIS_URL ?? "redis://localhost:6380/15";

if (!new URL(databaseUrl).pathname.endsWith("_test")) {
  throw new Error('TEST_DATABASE_URL must name a database ending in "_test": the tests delete all of its data.');
}
if (!/^\/[1-9]\d*$/.test(new URL(redisUrl).pathname)) {
  throw new Error("TEST_REDIS_URL must select a non-default Redis database, e.g. redis://localhost:6380/15");
}

Object.assign(process.env, {
  NODE_ENV: "test",
  DATABASE_URL: databaseUrl,
  REDIS_URL: redisUrl,
  ACCESS_TOKEN_SECRET: "test-only-secret-that-is-long-enough-1234",
  ACCESS_TOKEN_TTL_MIN: "15",
  REFRESH_TOKEN_TTL_DAYS: "14",
  COOKIE_SECURE: "false",
  COOKIE_DOMAIN: "",
  SECURE_APP_KEY: "test-secure-app-key",
  SMTP_URL: "smtp://localhost:1",
  SSO_ISSUER: "https://sso.test",
  SSO_CLIENT_ID: "codecampus",
  SSO_CLIENT_SECRET: "secret",
  SSO_ALLOWED_DOMAINS: "college.test",
  ANTHROPIC_API_KEY: "test-key",
  AI_REQUESTS_PER_HOUR: "3",
});
