import { z } from 'zod';

const email = z.string().trim().email('A valid email is required');
const signupPassword = z.string().min(8, 'Password must be at least 8 characters');
const loginPassword = z.string().min(1, 'Password is required');

export const signupSchema = z.object({
  email,
  password: signupPassword,
  name: z.string().trim().min(1, 'Name is required'),
}).strip();

export const loginSchema = z.object({ email, password: loginPassword }).strip();

/** @param {import('zod').ZodError} error @returns {string} The first validation message. */
export function firstValidationMessage(error) {
  return error.issues[0]?.message ?? 'Invalid request body';
}

