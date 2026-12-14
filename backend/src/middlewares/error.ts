import { NextFunction, Request, Response } from "express";
import { Prisma } from "@prisma/client";
import { AppError } from "../lib/http";

export function notFoundHandler(req: Request, res: Response) {
  res.status(404).json({ Success: false, Message: `Route ${req.method} ${req.path} not found`, Data: null, Errors: null });
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      Success: false,
      Message: err.message,
      Data: null,
      Errors: { code: err.code ?? null, details: err.details ?? null },
    });
  }
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2002") {
      return res.status(409).json({ Success: false, Message: "A record with this value already exists", Data: null, Errors: { code: "CONFLICT", details: err.meta ?? null } });
    }
    if (err.code === "P2025") {
      return res.status(404).json({ Success: false, Message: "Record not found", Data: null, Errors: { code: "NOT_FOUND" } });
    }
  }
  if (err instanceof SyntaxError && "body" in (err as object)) {
    return res.status(400).json({ Success: false, Message: "Malformed JSON body", Data: null, Errors: { code: "BAD_REQUEST" } });
  }
  console.error("[unhandled]", err);
  return res.status(500).json({ Success: false, Message: "Internal Server Error", Data: null, Errors: { code: "INTERNAL" } });
}
