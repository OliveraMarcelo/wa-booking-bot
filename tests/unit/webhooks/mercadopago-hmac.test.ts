import { describe, it, expect, vi, beforeEach } from 'vitest';
import crypto from 'crypto';
import supertest from 'supertest';
import express from 'express';
import { mpHmacMiddleware } from '../../../src/webhooks/mercadopago/hmac.middleware';

vi.mock('../../../src/shared/logger', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), fatal: vi.fn() },
}));
vi.mock('../../../src/middleware/correlation-id', () => ({
  getCorrelationId: () => 'test-cid',
  correlationIdMiddleware: (_r: unknown, _s: unknown, n: () => void) => n(),
}));

const SECRET = 'test-webhook-secret';
const NOTIFICATION_ID = 'notif-123';
const TIMESTAMP = '1700000000';

function buildSignature(ts: string, notifId: string): string {
  const signed = `${ts}:${notifId}`;
  const hash = crypto.createHmac('sha256', SECRET).update(signed).digest('hex');
  return `ts=${ts},v1=${hash}`;
}

function makeApp(next: () => void): express.Application {
  const app = express();
  app.post('/webhook/mercadopago', mpHmacMiddleware, (_req, res) => {
    next();
    res.sendStatus(200);
  });
  return app;
}

beforeEach(() => {
  process.env.MP_WEBHOOK_SECRET = SECRET;
});

describe('MP HMAC middleware', () => {
  it('firma válida (notificationId en query) → llama next() y responde 200', async () => {
    const nextFn = vi.fn();
    const app = makeApp(nextFn);
    const body = JSON.stringify({ id: 'event-1', data: { id: NOTIFICATION_ID } });
    const sig = buildSignature(TIMESTAMP, NOTIFICATION_ID);

    const res = await supertest(app)
      .post(`/webhook/mercadopago?id=${NOTIFICATION_ID}`)
      .set('x-signature', sig)
      .set('Content-Type', 'application/json')
      .send(body);

    expect(res.status).toBe(200);
    expect(nextFn).toHaveBeenCalledOnce();
  });

  it('firma válida (notificationId en body.data.id) → llama next()', async () => {
    const nextFn = vi.fn();
    const app = makeApp(nextFn);
    const body = JSON.stringify({ id: 'event-2', data: { id: NOTIFICATION_ID } });
    const sig = buildSignature(TIMESTAMP, NOTIFICATION_ID);

    const res = await supertest(app)
      .post('/webhook/mercadopago')
      .set('x-signature', sig)
      .set('Content-Type', 'application/json')
      .send(body);

    expect(res.status).toBe(200);
    expect(nextFn).toHaveBeenCalledOnce();
  });

  it('firma inválida → responde 400, no llama next()', async () => {
    const nextFn = vi.fn();
    const app = makeApp(nextFn);
    const body = JSON.stringify({ id: 'event-3', data: { id: NOTIFICATION_ID } });

    const res = await supertest(app)
      .post(`/webhook/mercadopago?id=${NOTIFICATION_ID}`)
      .set('x-signature', `ts=${TIMESTAMP},v1=aabbccdd1234567890abcdef1234567890abcdef1234567890abcdef12345678`)
      .set('Content-Type', 'application/json')
      .send(body);

    expect(res.status).toBe(400);
    expect(nextFn).not.toHaveBeenCalled();
  });

  it('header x-signature ausente → responde 400', async () => {
    const nextFn = vi.fn();
    const app = makeApp(nextFn);

    const res = await supertest(app)
      .post('/webhook/mercadopago')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ id: 'event-4', data: { id: NOTIFICATION_ID } }));

    expect(res.status).toBe(400);
    expect(nextFn).not.toHaveBeenCalled();
  });

  it('header mal formado (sin ts= o v1=) → responde 400', async () => {
    const nextFn = vi.fn();
    const app = makeApp(nextFn);

    const res = await supertest(app)
      .post('/webhook/mercadopago')
      .set('x-signature', 'invalid-header-format')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ id: 'event-5', data: { id: NOTIFICATION_ID } }));

    expect(res.status).toBe(400);
    expect(nextFn).not.toHaveBeenCalled();
  });
});
