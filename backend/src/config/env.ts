import "dotenv/config";
import { z } from "zod";

/** docker-compose passes unset variables as "", which must mean "not configured". */
const optional = <T extends z.ZodTypeAny>(s: T) => z.preprocess((v) => (v === "" ? undefined : v), s.optional());

const schema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().default(4000),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().default("redis://localhost:6379"),
  RABBITMQ_URL: z.string().default("amqp://guest:guest@localhost:5672"),
  FRONTEND_URL: z.string().default("http://localhost:5173"),

  ACCESS_TOKEN_SECRET: z.string().min(32, "ACCESS_TOKEN_SECRET must be at least 32 characters"),
  ACCESS_TOKEN_TTL_MIN: z.coerce.number().default(15),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().default(14),
  COOKIE_SECURE: z
    .string()
    .optional()
    .transform((v) => v === "true"),
  COOKIE_DOMAIN: z.string().optional(),

  ADMIN_EMAIL: z.string().email().optional(),
  ADMIN_PASSWORD: z.string().min(8).optional(),

  /** Shared with the CodeCampus Secure desktop app. Secure contests cannot start without it. */
  SECURE_APP_KEY: optional(z.string().min(16, "SECURE_APP_KEY must be at least 16 characters")),

  /** Password reset by e-mail, e.g. smtps://user:pass@smtp.gmail.com:465. Off when empty. */
  SMTP_URL: optional(z.string()),
  MAIL_FROM: z.string().default("CodeCampus <no-reply@codecampus.local>"),

  /** College single sign-on (OpenID Connect: Google Workspace, Microsoft Entra, Keycloak…). Off when empty. */
  SSO_ISSUER: optional(z.string().url()),
  SSO_CLIENT_ID: optional(z.string()),
  SSO_CLIENT_SECRET: optional(z.string()),
  SSO_LABEL: z.string().default("college account"),
  /** Comma-separated e-mail domains allowed to sign in, e.g. jecassam.ac.in */
  SSO_ALLOWED_DOMAINS: z.string().default("").transform((v) => v.split(",").map((d) => d.trim().toLowerCase()).filter(Boolean)),

  /** AI hints and code review while practising. Off when empty. */
  ANTHROPIC_API_KEY: optional(z.string()),
  AI_MODEL: z.string().default("claude-opus-5-6"),
  AI_REQUESTS_PER_HOUR: z.coerce.number().int().min(1).default(15),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error("❌ Invalid environment configuration:");
  for (const issue of parsed.error.issues) console.error(`   ${issue.path.join(".")}: ${issue.message}`);
  process.exit(1);
}

export const env = parsed.data;
export const isProd = env.NODE_ENV === "production";
