/**
 * College single sign-on with OpenID Connect (authorization code flow + PKCE).
 * The ID token arrives straight from the provider over TLS, so per OIDC Core §3.1.3.7 its claims
 * are checked (issuer, audience, expiry, nonce) without a separate signature check.
 */
import crypto from "crypto";
import jwt from "jsonwebtoken";
import { env } from "../../config/env";
import { AppError } from "../../lib/http";
import { prisma } from "../../lib/prisma";
import { redis } from "../../lib/redis";
import { hashPassword } from "./auth.service";
import { endSessions } from "./logins";

export const ssoEnabled = () => !!(env.SSO_ISSUER && env.SSO_CLIENT_ID && env.SSO_CLIENT_SECRET);
const redirectUri = () => `${env.FRONTEND_URL.replace(/\/$/, "")}/api/v1/auth/sso/callback`;
const fail = (m: string) => new AppError(m, 401, "SSO_FAILED");

type Discovery = { issuer: string; authorization_endpoint: string; token_endpoint: string };
let discovery: Promise<Discovery> | null = null;
function discover() {
  discovery ??= fetch(`${env.SSO_ISSUER!.replace(/\/$/, "")}/.well-known/openid-configuration`, { signal: AbortSignal.timeout(10_000) })
    .then((r) => { if (!r.ok) throw fail("The college sign-in service is not reachable"); return r.json() as Promise<Discovery>; })
    .catch((e) => { discovery = null; throw e; });
  return discovery;
}

const random = () => crypto.randomBytes(32).toString("base64url");

/** Where to send the browser. `state` must also be put in a cookie, tying the reply to this browser. */
export async function ssoStart() {
  const d = await discover();
  const [state, nonce, verifier] = [random(), random(), random()];
  await redis.set(`sso:${state}`, JSON.stringify({ nonce, verifier }), "EX", 600);
  const url = new URL(d.authorization_endpoint);
  url.search = new URLSearchParams({
    response_type: "code", client_id: env.SSO_CLIENT_ID!, redirect_uri: redirectUri(), scope: "openid email profile", state, nonce,
    code_challenge: crypto.createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256",
  }).toString();
  return { url: url.toString(), state };
}

export async function ssoFinish(code: string, state: string) {
  const saved = await redis.getdel(`sso:${state}`);
  if (!saved) throw fail("The sign-in took too long. Please try again.");
  const { nonce, verifier } = JSON.parse(saved) as { nonce: string; verifier: string };
  const d = await discover();
  const res = await fetch(d.token_endpoint, {
    method: "POST", signal: AbortSignal.timeout(10_000),
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code", code, redirect_uri: redirectUri(), code_verifier: verifier,
      client_id: env.SSO_CLIENT_ID!, client_secret: env.SSO_CLIENT_SECRET!,
    }),
  });
  const { id_token } = (await res.json().catch(() => ({}))) as { id_token?: string };
  const claims = id_token ? (jwt.decode(id_token) as jwt.JwtPayload | null) : null;
  const audience = claims && ([] as string[]).concat(claims.aud ?? []);
  if (!res.ok || !claims || claims.iss !== d.issuer || !audience!.includes(env.SSO_CLIENT_ID!) || claims.nonce !== nonce || !claims.sub || (claims.exp ?? 0) * 1000 < Date.now()) {
    throw fail("The college sign-in could not be verified");
  }
  const email = String(claims.email ?? "").toLowerCase();
  if (!email || claims.email_verified === false) throw fail("Your college account has no verified e-mail address");
  if (env.SSO_ALLOWED_DOMAINS.length && !env.SSO_ALLOWED_DOMAINS.includes(email.split("@")[1])) {
    throw fail(`Use your college e-mail address (${env.SSO_ALLOWED_DOMAINS.join(", ")})`);
  }

  const ssoSubject = `${claims.iss}|${claims.sub}`;
  let user = (await prisma.user.findUnique({ where: { ssoSubject } })) ?? (await prisma.user.findUnique({ where: { email } }));
  if (user?.ssoSubject && user.ssoSubject !== ssoSubject) throw fail("This e-mail is linked to a different college account. Ask your faculty.");
  if (!user) {
    user = await prisma.user.create({ data: { email, ssoSubject, name: String(claims.name ?? email.split("@")[0]).slice(0, 80), role: "STUDENT", passwordHash: await hashPassword(random()) } });
  } else if (!user.ssoSubject) {
    // Sign-up does not verify e-mails, so someone else may have registered this address first:
    // linking a student account drops its old password and sessions.
    if (user.role === "STUDENT") await endSessions({ userId: user.id }, "ACCOUNT_CHANGED");
    user = await prisma.user.update({ where: { id: user.id }, data: { ssoSubject, ...(user.role === "STUDENT" ? { passwordHash: await hashPassword(random()) } : {}) } });
  }
  if (!user.isActive) throw fail("This account has been disabled. Contact your faculty administrator.");
  return user;
}
