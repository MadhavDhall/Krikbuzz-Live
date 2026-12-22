import { Router } from 'express';
import { login, logout, me, requireAuth, signup } from '../auth.js';
import { firstValidationMessage, loginSchema, signupSchema } from '../validation/auth.js';

const authRouter = Router();

function validateBody(schema) {
  return (request, response, next) => {
    const result = schema.safeParse(request.body);
    if (!result.success) return response.status(400).json({ error: firstValidationMessage(result.error) });
    request.body = result.data;
    return next();
  };
}

authRouter.post('/signup', validateBody(signupSchema), signup);
authRouter.post('/login', validateBody(loginSchema), login);
authRouter.get('/me', requireAuth, me);
authRouter.post('/logout', logout);

export { authRouter };

