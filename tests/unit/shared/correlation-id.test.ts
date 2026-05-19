import { describe, it, expect, vi } from 'vitest';
import { AsyncLocalStorage } from 'async_hooks';
import crypto from 'crypto';
import supertest from 'supertest';
import express from 'express';
import { correlationIdMiddleware, getCorrelationId, asyncLocalStorage } from '../../../src/middleware/correlation-id';
import { hashWaId } from '../../../src/shared/context';

vi.mock('../../../src/shared/logger', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), fatal: vi.fn() },
}));

function makeApp(): express.Application {
  const app = express();
  app.use(correlationIdMiddleware);
  app.get('/test', (req, res) => {
    res.json({ correlationId: getCorrelationId() });
  });
  return app;
}

describe('correlationIdMiddleware', () => {
  it('genera un UUID cuando no hay x-correlation-id en el request', async () => {
    const res = await supertest(makeApp()).get('/test');
    expect(res.status).toBe(200);
    expect(res.body.correlationId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
    );
  });

  it('propaga el x-correlation-id del request si ya viene en el header', async () => {
    const existingId = 'my-trace-id-12345';
    const res = await supertest(makeApp()).get('/test').set('x-correlation-id', existingId);
    expect(res.body.correlationId).toBe(existingId);
  });

  it('incluye x-correlation-id en el header de respuesta', async () => {
    const res = await supertest(makeApp()).get('/test');
    expect(res.headers['x-correlation-id']).toBeDefined();
  });

  it('cada request recibe su propio correlationId (aislamiento de AsyncLocalStorage)', async () => {
    const app = makeApp();
    const [res1, res2] = await Promise.all([supertest(app).get('/test'), supertest(app).get('/test')]);
    expect(res1.body.correlationId).not.toBe(res2.body.correlationId);
  });
});

describe('getCorrelationId()', () => {
  it('retorna undefined fuera del contexto AsyncLocalStorage', () => {
    expect(getCorrelationId()).toBeUndefined();
  });

  it('retorna el correlationId dentro del contexto', () => {
    const als = asyncLocalStorage as AsyncLocalStorage<{ correlationId: string }>;
    let captured: string | undefined;
    als.run({ correlationId: 'ctx-abc' }, () => {
      captured = getCorrelationId();
    });
    expect(captured).toBe('ctx-abc');
  });
});

describe('hashWaId()', () => {
  it('retorna un hash SHA-256 en hex de 64 caracteres', () => {
    const hash = hashWaId('5491112345678');
    expect(hash).toHaveLength(64);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('es determinista — el mismo waId produce el mismo hash', () => {
    expect(hashWaId('5491112345678')).toBe(hashWaId('5491112345678'));
  });

  it('waIds distintos producen hashes distintos', () => {
    expect(hashWaId('5491112345678')).not.toBe(hashWaId('5491198765432'));
  });

  it('coincide con SHA-256 estándar', () => {
    const waId = '5491100000001';
    const expected = crypto.createHash('sha256').update(waId).digest('hex');
    expect(hashWaId(waId)).toBe(expected);
  });
});
