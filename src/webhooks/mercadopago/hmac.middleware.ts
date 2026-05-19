import crypto from 'crypto';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import logger from '../../shared/logger';
import { getCorrelationId } from '../../middleware/correlation-id';

const parseRawBody = express.raw({ type: '*/*' });

function parseSignatureHeader(header: string): { ts: string; v1: string } | null {
  const tsMatch = header.match(/ts=(\d+)/);
  const v1Match = header.match(/v1=([a-f0-9]+)/);
  if (!tsMatch || !v1Match) return null;
  return { ts: tsMatch[1], v1: v1Match[1] };
}

function warnAndReject(res: Response): void {
  logger.warn({ event: 'webhook.hmac_failed', source: 'mercadopago', correlationId: getCorrelationId() });
  res.sendStatus(400);
}

export function mpHmacMiddleware(req: Request, res: Response, next: NextFunction): void {
  parseRawBody(req, res, () => {
    const raw = req.body as Buffer | undefined;
    req.rawBody = Buffer.isBuffer(raw) ? raw : Buffer.from('');

    const signatureHeader = req.headers['x-signature'] as string | undefined;
    const secret = process.env.MP_WEBHOOK_SECRET;

    if (!signatureHeader || !secret) {
      warnAndReject(res);
      return;
    }

    const parsed = parseSignatureHeader(signatureHeader);
    if (!parsed) {
      warnAndReject(res);
      return;
    }

    let body: Record<string, unknown> = {};
    try {
      body = JSON.parse(req.rawBody.toString()) as Record<string, unknown>;
    } catch {
      // body stays empty
    }

    const queryId = req.query['id'] as string | undefined;
    const bodyDataId = (body.data as Record<string, unknown> | undefined)?.id;
    const notificationId = queryId ?? String(bodyDataId ?? '');

    if (!notificationId) {
      warnAndReject(res);
      return;
    }

    const expected = crypto
      .createHmac('sha256', secret)
      .update(`${parsed.ts}:${notificationId}`)
      .digest('hex');

    if (expected.length !== parsed.v1.length) {
      warnAndReject(res);
      return;
    }

    let valid = false;
    try {
      valid = crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(parsed.v1));
    } catch {
      // mismatched buffer lengths — stays false
    }

    if (!valid) {
      warnAndReject(res);
      return;
    }

    req.body = body;
    next();
  });
}
