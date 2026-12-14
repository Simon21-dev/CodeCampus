import { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { Role } from "@prisma/client";
import { ACCESS_COOKIE, verifyAccessToken } from "../modules/auth/tokens";
import { forbidden, unauthorized } from "../lib/http";

export interface AuthUser {
  id: string;
  role: Role;
  sid: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthUser;
    }
  }
}

function readToken(req: Request): string | undefined {
  const cookie = req.cookies?.[ACCESS_COOKIE];
  if (cookie) return cookie;
  const header = req.headers.authorization;
  if (header?.startsWith("Bearer ")) return header.slice(7);
  return undefined;
}

/**
 * Attaches req.auth when a valid access token is present; never rejects.
 * Verification only — refreshing is the client's job via POST /auth/refresh.
 */
export function optionalAuth(req: Request, _res: Response, next: NextFunction) {
  const token = readToken(req);
  if (token) {
    try {
      const p = verifyAccessToken(token);
      req.auth = { id: p.sub, role: p.role, sid: p.sid };
    } catch {
      /* treat as anonymous */
    }
  }
  next();
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const token = readToken(req);
  if (!token) return next(unauthorized("Authentication required", "NO_TOKEN"));
  try {
    const p = verifyAccessToken(token);
    req.auth = { id: p.sub, role: p.role, sid: p.sid };
    return next();
  } catch (e) {
    if (e instanceof jwt.TokenExpiredError) return next(unauthorized("Access token expired", "TOKEN_EXPIRED"));
    return next(unauthorized("Invalid access token", "TOKEN_INVALID"));
  }
}

export function requireRole(...roles: Role[]) {
  return (req: Request, res: Response, next: NextFunction) =>
    requireAuth(req, res, (err?: unknown) => {
      if (err) return next(err);
      if (!roles.includes(req.auth!.role)) return next(forbidden());
      next();
    });
}

export const requireAdmin = requireRole(Role.ADMIN);
