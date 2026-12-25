import { z } from "zod";

export const password = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(128)
  .regex(/[A-Za-z]/, "Password must contain a letter")
  .regex(/[0-9]/, "Password must contain a number");

export const email = z.string().trim().toLowerCase().email("Invalid email address").max(120);

export const signupSchema = z.object({
  name: z.string().trim().min(2, "Name is required").max(80),
  email,
  password,
  rollNumber: z.string().trim().max(40).optional(),
  batch: z.string().trim().max(40).optional(),
});

export const loginSchema = z.object({
  email,
  password: z.string().min(1, "Password is required").max(128),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: password,
});

export const profileSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  rollNumber: z.string().trim().max(40).nullable().optional(),
  batch: z.string().trim().max(40).nullable().optional(),
});

export const forgotSchema = z.object({ email });
export const resetSchema = z.object({ token: z.string().min(20).max(200), newPassword: password });
