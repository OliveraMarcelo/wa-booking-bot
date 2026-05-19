import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';
import logger from '../../shared/logger';
import { getCorrelationId } from '../../middleware/correlation-id';

export const authRouter = Router();

const loginRateLimit = rateLimit({
  windowMs: 60_000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => {
    res.status(429).json({
      type: 'about:blank',
      title: 'Too Many Requests',
      status: 429,
      detail: 'Too many login attempts. Try again later.',
      instance: '/api/v1/auth/login',
    });
  },
});

authRouter.post('/login', loginRateLimit, async (req, res) => {
  const { email, password } = req.body as Record<string, unknown>;

  if (typeof email !== 'string' || typeof password !== 'string') {
    res.status(400).json({
      type: 'about:blank',
      title: 'Bad Request',
      status: 400,
      detail: 'email and password are required',
      instance: '/api/v1/auth/login',
    });
    return;
  }

  const adminEmail = process.env.ADMIN_EMAIL ?? '';
  const adminHash = process.env.ADMIN_PASSWORD_HASH ?? '';
  const jwtSecret = process.env.JWT_SECRET ?? '';

  // Siempre comparar para evitar timing attacks
  const hashToCompare = adminHash || '$2a$10$invalidhashpadding000000000000000000000000000000000000000';
  const passwordMatch = await bcrypt.compare(password, hashToCompare);
  const emailMatch = email.toLowerCase() === adminEmail.toLowerCase();

  if (!passwordMatch || !emailMatch || !adminEmail || !adminHash || !jwtSecret) {
    logger.warn({ event: 'auth.login.failed', correlationId: getCorrelationId() });
    res.status(401).json({
      type: 'about:blank',
      title: 'Unauthorized',
      status: 401,
      detail: 'Invalid credentials',
      instance: '/api/v1/auth/login',
    });
    return;
  }

  const token = jwt.sign(
    { sub: 'admin', email: adminEmail, role: 'admin' },
    jwtSecret,
    { expiresIn: '24h' }
  );

  logger.info({ event: 'auth.login.success', correlationId: getCorrelationId() });
  res.json({ token, expiresIn: 86400 });
});
