import { Router } from 'express';
import { login, signup } from '../auth.js';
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

export { authRouter };

