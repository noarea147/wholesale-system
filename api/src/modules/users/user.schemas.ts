import { z } from "zod";
import { LOCALES } from "../../lib/locale.js";

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email({ message: "Invalid email address" }).max(254));

// Upper bound keeps hashing cost bounded against oversized inputs.
export const passwordSchema = z.string().min(10, "Password must be at least 10 characters").max(128);

export const fullNameSchema = z.string().trim().min(1).max(120);

export const phoneSchema = z
  .string()
  .trim()
  .regex(/^\+?[0-9 ()-]{6,20}$/, "Invalid phone number");

/** Explicit allowlist: role, email, status and password can never be changed here. */
export const updateProfileSchema = z
  .strictObject({
    fullName: fullNameSchema.optional(),
    phone: phoneSchema.nullable().optional(),
    locale: z.enum(LOCALES).optional(),
  })
  .refine((body) => Object.keys(body).length > 0, { message: "Nothing to update" });

export const deleteAccountSchema = z.strictObject({ password: z.string().min(1).max(128) });

export const changeEmailSchema = z.strictObject({ newEmail: emailSchema, password: z.string().min(1).max(128) });

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
