import jwt from 'jsonwebtoken';
import type { Request, Response, NextFunction } from 'express';
import logger from '../../shared/logger';
import { getCorrelationId } from '../../middleware/correlation-id';
import type { AdminTokenPayload } from './types';

function rfc7807(res: Response, status: number, title: string, detail: string, instance: string): void {
  res.status(status).json({
    type: 'about:blank',
    title,
    status,
    detail,
    instance,
  });
}

export function jwtMiddleware(req: Request, res: Response, next: NextFunction): void {
  const auth = req.headers.authorization;
  if (!auth?.startsWith('Bearer ')) {
    rfc7807(res, 401, 'Unauthorized', 'Missing or malformed Authorization header', req.path);
    return;
  }

  const token = auth.slice(7);
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    logger.error({ event: 'auth.jwt_secret_missing', correlationId: getCorrelationId() });
    rfc7807(res, 500, 'Internal Server Error', 'Server misconfiguration', req.path);
    return;
  }

  try {
    const payload = jwt.verify(token, secret) as AdminTokenPayload;
    req.admin = payload;
    logger.info({ event: 'auth.verified', correlationId: getCorrelationId(), email: payload.email });
    next();
  } catch {
    rfc7807(res, 401, 'Unauthorized', 'Invalid or expired token', req.path);
  }
}
