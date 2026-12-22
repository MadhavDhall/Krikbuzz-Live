import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

/**
 * Seeds an optional local fan account without ever granting admin privileges.
 * Match and roster data intentionally waits for the Phase 2 schema.
 */
async function seed() {
  const email = process.env.DEMO_USER_EMAIL?.trim().toLowerCase();
  const password = process.env.DEMO_USER_PASSWORD;
  if (!email || !password) {
    console.log('No DEMO_USER_EMAIL/DEMO_USER_PASSWORD supplied; no user seeded.');
    console.log('Demo match and roster seed will be added with the Phase 2 models.');
    return;
  }

  const passwordHash = await bcrypt.hash(password, 12);
  await prisma.user.upsert({
    where: { email },
    update: { passwordHash, name: 'Demo Fan', isAdmin: false },
    create: { email, passwordHash, name: 'Demo Fan', isAdmin: false },
  });
  console.log(`Seeded fan account ${email}`);
}

seed().finally(() => prisma.$disconnect());
