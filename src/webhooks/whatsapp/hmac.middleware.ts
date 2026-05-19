import crypto from 'crypto';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import logger from '../../shared/logger';
import { getCorrelationId } from '../../middleware/correlation-id';

declare global {
  namespace Express {
    interface Request {
      rawBody?: Buffer;
    }
  }
}

const parseRawBody = express.raw({ type: '*/*' });

export function hmacMiddleware(req: Request, res: Response, next: NextFunction): void {
  parseRawBody(req, res, () => {
    const raw = req.body as Buffer | undefined;
    req.rawBody = Buffer.isBuffer(raw) ? raw : Buffer.from('');

    const signature = req.headers['x-hub-signature-256'] as string | undefined;
    const secret = process.env.WA_APP_SECRET;

    if (!signature || !secret) {
      logger.warn({ event: 'webhook.hmac_failed', correlationId: getCorrelationId() });
      res.sendStatus(400);
      return;
    }

    const expected = `sha256=${crypto.createHmac('sha256', secret).update(req.rawBody).digest('hex')}`;

    let valid = false;
    try {
      valid = crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
    } catch {
      // Longitudes diferentes — firma inválida
    }

    if (!valid) {
      logger.warn({ event: 'webhook.hmac_failed', correlationId: getCorrelationId() });
      res.sendStatus(400);
      return;
    }

    try {
      req.body = JSON.parse(req.rawBody.toString());
    } catch {
      req.body = {};
    }

    next();
  });
}
