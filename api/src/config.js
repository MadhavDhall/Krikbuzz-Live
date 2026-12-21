import 'dotenv/config';

const requiredVariables = ['PORT', 'DATABASE_URL', 'REDIS_URL', 'JWT_SECRET', 'ADMIN_EMAIL'];
const missingVariables = requiredVariables.filter((name) => !process.env[name]);

if (missingVariables.length > 0) {
  throw new Error(`Missing required environment variables: ${missingVariables.join(', ')}`);
}

/** @returns {{ PORT: number, DATABASE_URL: string, REDIS_URL: string, JWT_SECRET: string, ADMIN_EMAIL: string }} */
export function getConfig() {
  return {
    PORT: Number(process.env.PORT),
    DATABASE_URL: process.env.DATABASE_URL,
    REDIS_URL: process.env.REDIS_URL,
    JWT_SECRET: process.env.JWT_SECRET,
    ADMIN_EMAIL: process.env.ADMIN_EMAIL,
  };
}

export const config = getConfig();

