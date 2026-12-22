import { prisma } from '../db.js';
import { asyncHandler } from './asyncHandler.js';

/**
 * Allows only users whose current database record is marked as an admin.
 *
 * @type {import('express').RequestHandler}
 */
export const requireAdmin = asyncHandler(async (request, response, next) => {
  const user = await prisma.user.findUnique({
    where: { id: BigInt(request.userId) },
    select: { isAdmin: true },
  });

  if (!user?.isAdmin) {
    response.status(403).json({ error: 'Admin access is required' });
    return;
  }
  next();
});
