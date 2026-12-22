import 'dotenv/config';

const requiredVariables = ['PORT', 'DATABASE_URL', 'REDIS_URL', 'JWT_SECRET'];
const missingVariables = requiredVariables.filter((name) => !process.env[name]);

if (missingVariables.length > 0) {
  throw new Error(`Missing required environment variables: ${missingVariables.join(', ')}`);
}

/** @returns {{ PORT: number, DATABASE_URL: string, REDIS_URL: string, JWT_SECRET: string, CORS_ORIGIN: string, NODE_ENV: string }} */
export function getConfig() {
  return {
    PORT: Number(process.env.PORT),
    DATABASE_URL: process.env.DATABASE_URL,
    REDIS_URL: process.env.REDIS_URL,
    JWT_SECRET: process.env.JWT_SECRET,
    CORS_ORIGIN: process.env.CORS_ORIGIN ?? 'http://localhost:5173',
    NODE_ENV: process.env.NODE_ENV ?? 'development',
  };
}

export const config = getConfig();

