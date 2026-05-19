import { describe, it, expect, vi, beforeEach } from 'vitest';
import crypto from 'crypto';
import request from 'supertest';
import express from 'express';
import { hmacMiddleware } from '../../../src/webhooks/whatsapp/hmac.middleware';

vi.mock('../../../src/shared/logger', () => ({
  default: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn(), fatal: vi.fn() },
}));

vi.mock('../../../src/middleware/correlation-id', () => ({
  correlationIdMiddleware: (_req: unknown, _res: unknown, next: () => void) => next(),
  getCorrelationId: () => 'test-correlation-id',
  asyncLocalStorage: { run: (_: unknown, fn: () => void) => fn(), getStore: () => undefined },
}));

const SECRET = 'test-secret';
const VERIFY_TOKEN = 'test-verify-token';

function sign(body: string): string {
  return `sha256=${crypto.createHmac('sha256', SECRET).update(Buffer.from(body)).digest('hex')}`;
}

function buildApp() {
  const app = express();
  app.use('/webhook/whatsapp', (req, res, next) => {
    if (req.method === 'GET') {
      const mode = req.query['hub.mode'];
      const token = req.query['hub.verify_token'];
      const challenge = req.query['hub.challenge'];
      if (mode === 'subscribe' && token === VERIFY_TOKEN) {
        res.send(challenge);
      } else {
        res.sendStatus(403);
      }
      return;
    }
    next();
  });
  app.post('/webhook/whatsapp', hmacMiddleware, (_req, res) => res.sendStatus(200));
  return app;
}

describe('HMAC middleware', () => {
  let app: ReturnType<typeof buildApp>;

  beforeEach(() => {
    process.env.WA_APP_SECRET = SECRET;
    process.env.WA_VERIFY_TOKEN = VERIFY_TOKEN;
    app = buildApp();
  });

  it('firma válida → llama next() y responde 200', async () => {
    const body = JSON.stringify({ test: true });
    const res = await request(app)
      .post('/webhook/whatsapp')
      .set('x-hub-signature-256', sign(body))
      .set('content-type', 'application/json')
      .send(body);
    expect(res.status).toBe(200);
  });

  it('firma inválida → responde 400', async () => {
    const res = await request(app)
      .post('/webhook/whatsapp')
      .set('x-hub-signature-256', 'sha256=invalida')
      .set('content-type', 'application/json')
      .send('{"test":true}');
    expect(res.status).toBe(400);
  });

  it('header X-Hub-Signature-256 ausente → responde 400', async () => {
    const res = await request(app)
      .post('/webhook/whatsapp')
      .set('content-type', 'application/json')
      .send('{"test":true}');
    expect(res.status).toBe(400);
  });

  it('GET con token correcto → responde con hub.challenge', async () => {
    const res = await request(app).get(
      '/webhook/whatsapp?hub.mode=subscribe&hub.verify_token=test-verify-token&hub.challenge=mi-challenge'
    );
    expect(res.status).toBe(200);
    expect(res.text).toBe('mi-challenge');
  });

  it('GET con token incorrecto → responde 403', async () => {
    const res = await request(app).get(
      '/webhook/whatsapp?hub.mode=subscribe&hub.verify_token=incorrecto&hub.challenge=mi-challenge'
    );
    expect(res.status).toBe(403);
  });
});
