import type { Request, Response, NextFunction } from 'express';
import logger from '../shared/logger';
import { getCorrelationId } from './correlation-id';

export function errorHandler(err: Error, req: Request, res: Response, _next: NextFunction): void {
  logger.error({ err, correlationId: getCorrelationId() }, 'Unhandled error');
  if (req.path.includes('/webhooks/')) {
    res.sendStatus(200);
    return;
  }
  res.status(500).json({ error: 'Internal server error', correlationId: getCorrelationId() });
}
