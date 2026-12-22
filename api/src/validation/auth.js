import { z } from 'zod';

const email = z.string().trim().email('A valid email is required');
const password = z.string().min(8, 'Password must be at least 8 characters');

export const signupSchema = z.object({
  email,
  password,
  name: z.string().trim().min(1, 'Name is required'),
}).strict();

export const loginSchema = z.object({ email, password }).strict();

/** @param {import('zod').ZodError} error @returns {string} The first validation message. */
export function firstValidationMessage(error) {
  return error.issues[0]?.message ?? 'Invalid request body';
}

