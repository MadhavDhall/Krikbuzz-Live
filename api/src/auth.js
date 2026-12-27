import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { config } from './config.js';
import { prisma } from './db.js';
import { asyncHandler } from './middleware/asyncHandler.js';

const passwordRounds = 12;
const sessionCookieName = 'krikbuzz_session';
const sessionMaxAge = 7 * 24 * 60 * 60;

export function publicUser(user) {
  return {
    id: String(user.id),
    email: user.email,
    name: user.name,
    joinedAt: user.joinedAt,
    isAdmin: user.isAdmin,
    role: user.isAdmin ? 'admin' : 'fan',
  };
}

function createToken(user) {
  return jwt.sign({ sub: String(user.id) }, config.JWT_SECRET, { expiresIn: '7d' });
}

function setSessionCookie(response, token) {
  const attributes = [
    `${sessionCookieName}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'Path=/',
    'SameSite=Lax',
    `Max-Age=${sessionMaxAge}`,
  ];
  if (config.NODE_ENV === 'production') attributes.push('Secure');
  response.setHeader('Set-Cookie', attributes.join('; '));
}

function clearSessionCookie(response) {
  response.setHeader('Set-Cookie', `${sessionCookieName}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`);
}

function getSessionToken(request) {
  const cookies = request.headers.cookie?.split(';').map(cookie => cookie.trim()) ?? [];
  const sessionCookie = cookies.find(cookie => cookie.startsWith(`${sessionCookieName}=`));
  if (sessionCookie) return decodeURIComponent(sessionCookie.slice(sessionCookieName.length + 1));

  const authorization = request.headers.authorization;
  return authorization?.startsWith('Bearer ') ? authorization.slice(7) : null;
}

/** @param {import('express').Request} request @param {import('express').Response} response @returns {Promise<void>} */
export const signup = asyncHandler(async (request, response) => {
  const { email, password, name } = request.body;
  const normalizedEmail = email.trim().toLowerCase();
  const passwordHash = await bcrypt.hash(password, passwordRounds);

  try {
    const user = await prisma.user.create({
      data: { email: normalizedEmail, passwordHash, name: name.trim() },
    });
    const token = createToken(user);
    setSessionCookie(response, token);
    return response.status(201).set('Cache-Control', 'no-store').json({ token, user: publicUser(user) });
  } catch (databaseError) {
    if (databaseError.code === 'P2002') return response.status(409).json({ error: 'Email is already registered' });
    throw databaseError;
  }
});

/** @param {import('express').Request} request @param {import('express').Response} response @returns {Promise<void>} */
export const login = asyncHandler(async (request, response) => {
  const normalizedEmail = request.body.email.trim().toLowerCase();
  const user = await prisma.user.findUnique({ where: { email: normalizedEmail } });
  if (!user) return response.status(401).json({ error: 'Invalid email or password' });
  if (!(await bcrypt.compare(request.body.password, user.passwordHash))) return response.status(401).json({ error: 'Invalid email or password' });
  const token = createToken(user);
  setSessionCookie(response, token);
  return response.set('Cache-Control', 'no-store').json({ token, user: publicUser(user) });
});

/** @param {import('express').Request} _request @param {import('express').Response} response @returns {void} */
export function logout(_request, response) {
  clearSessionCookie(response);
  response.json({ message: 'Signed out successfully' });
}

/** @param {import('express').Request} request @param {import('express').Response} response @returns {Promise<void>} */
export const me = asyncHandler(async (request, response) => {
  const user = await prisma.user.findUnique({
    where: { id: BigInt(request.userId) },
  });

  if (!user) return response.status(401).json({ error: 'User account no longer exists' });
  return response.json({ user: publicUser(user) });
});

/** @param {import('express').Request} request @param {import('express').Response} response @param {import('express').NextFunction} next @returns {void} */
export function requireAuth(request, response, next) {
  const token = getSessionToken(request);
  if (!token) return response.status(401).json({ error: 'Authentication is required' });
  try {
    request.userId = jwt.verify(token, config.JWT_SECRET).sub;
    return next();
  } catch {
    return response.status(401).json({ error: 'Invalid or expired token' });
  }
}

