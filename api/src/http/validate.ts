import type { z } from "zod";
import { ValidationError } from "../lib/errors.js";

/** Validates untrusted input at the controller edge and returns typed data. */
export function parse<Schema extends z.ZodType>(schema: Schema, input: unknown): z.infer<Schema> {
  const result = schema.safeParse(input);
  if (!result.success) {
    const details = result.error.issues.map((issue) => ({
      path: issue.path.join("."),
      message: issue.message,
    }));
    throw new ValidationError(details);
  }
  return result.data;
}
