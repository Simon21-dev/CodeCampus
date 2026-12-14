import { ZodTypeAny, z } from "zod";
import { badRequest } from "../lib/http";

/** Parse input against a zod schema, throwing a 400 AppError with field errors. */
export function parse<S extends ZodTypeAny>(schema: S, input: unknown): z.infer<S> {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw badRequest(
      result.error.issues[0]?.message ?? "Invalid input",
      result.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    );
  }
  return result.data;
}
