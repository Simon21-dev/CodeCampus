import { Response } from "express";

/** Application error carrying an HTTP status and an optional machine-readable code. */
export class AppError extends Error {
  constructor(
    message: string,
    public statusCode = 500,
    public code?: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export const badRequest = (msg: string, details?: unknown) => new AppError(msg, 400, "BAD_REQUEST", details);
export const unauthorized = (msg = "Authentication required", code = "UNAUTHORIZED") => new AppError(msg, 401, code);
export const forbidden = (msg = "You do not have permission to do this") => new AppError(msg, 403, "FORBIDDEN");
export const notFound = (msg = "Not found") => new AppError(msg, 404, "NOT_FOUND");
export const conflict = (msg: string) => new AppError(msg, 409, "CONFLICT");

/** Response envelope kept from the original DeshCode services: { Success, Message, Data, Errors }. */
export function ok<T>(res: Response, data: T, message = "OK", status = 200) {
  return res.status(status).json({ Success: true, Message: message, Data: data, Errors: null });
}

export function pageParams(query: Record<string, unknown>, defLimit = 20, maxLimit = 100) {
  const page = Math.max(1, parseInt(String(query.page ?? "1"), 10) || 1);
  const limit = Math.min(maxLimit, Math.max(1, parseInt(String(query.limit ?? defLimit), 10) || defLimit));
  return { page, limit, skip: (page - 1) * limit };
}
