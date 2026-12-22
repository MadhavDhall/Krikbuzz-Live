import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { config } from './config.js';
import { prisma } from './db.js';

const passwordRounds = 12;

function publicUser(user) {
  return {
    id: String(user.id),
    email: user.email,
    name: user.name,
    joinedAt: user.joinedAt,
    isAdmin: user.isAdmin,
  };
}

function createToken(user) {
  return jwt.sign({ sub: String(user.id) }, config.JWT_SECRET, { expiresIn: '7d' });
}

/** @param {import('express').Request} request @param {import('express').Response} response @returns {Promise<void>} */
export async function signup(request, response) {
  const { email, password, name } = request.body;
  const normalizedEmail = email.trim().toLowerCase();
  const passwordHash = await bcrypt.hash(password, passwordRounds);

  try {
    const user = await prisma.user.create({
      data: { email: normalizedEmail, passwordHash, name: name.trim() },
    });
    return response.status(201).json({ token: createToken(user), user: publicUser(user) });
  } catch (databaseError) {
    if (databaseError.code === 'P2002') return response.status(409).json({ error: 'Email is already registered' });
    throw databaseError;
  }
}

/** @param {import('express').Request} request @param {import('express').Response} response @returns {Promise<void>} */
export async function login(request, response) {
  const normalizedEmail = request.body.email.trim().toLowerCase();
  const user = await prisma.user.findUnique({ where: { email: normalizedEmail } });
  if (!user || !(await bcrypt.compare(request.body.password, user.passwordHash))) {
    return response.status(401).json({ error: 'Invalid email or password' });
  }
  return response.json({ token: createToken(user), user: publicUser(user) });
}

/** @param {import('express').Request} request @param {import('express').Response} response @param {import('express').NextFunction} next @returns {void} */
export function requireAuth(request, response, next) {
  const authorization = request.headers.authorization;
  if (!authorization?.startsWith('Bearer ')) return response.status(401).json({ error: 'Bearer token is required' });
  try {
    request.userId = jwt.verify(authorization.slice(7), config.JWT_SECRET).sub;
    return next();
  } catch {
    return response.status(401).json({ error: 'Invalid or expired token' });
  }
}

