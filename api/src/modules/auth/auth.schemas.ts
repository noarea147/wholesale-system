import { z } from "zod";
import { emailSchema, fullNameSchema, passwordSchema, phoneSchema } from "../users/user.schemas.js";

const tokenSchema = z.string().min(20).max(200);

export const registerSchema = z.strictObject({
  email: emailSchema,
  password: passwordSchema,
  fullName: fullNameSchema,
  phone: phoneSchema.optional(),
});

export const loginSchema = z.strictObject({
  email: emailSchema,
  // No length policy on login: just bound it.
  password: z.string().min(1).max(128),
});

/** Mobile clients send the refresh token in the body; web clients use the cookie. */
export const refreshBodySchema = z.object({ refreshToken: tokenSchema.optional() });

export const verifyEmailSchema = z.strictObject({ token: tokenSchema });

export const forgotPasswordSchema = z.strictObject({ email: emailSchema });

export const resetPasswordSchema = z.strictObject({ token: tokenSchema, password: passwordSchema });

export const changePasswordSchema = z.strictObject({
  currentPassword: z.string().min(1).max(128),
  newPassword: passwordSchema,
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
