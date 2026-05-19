import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { GenericContainer, type StartedTestContainer } from 'testcontainers';
import { Pool } from 'pg';
import supertest from 'supertest';
import bcrypt from 'bcryptjs';
import { runMigrations } from '../../src/db/migrate';
import { createApp } from '../../src/app';
import type { BusinessConfig } from '../../src/config/types';
import express from 'express';

vi.mock('../../src/shared/logger', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), fatal: vi.fn() },
}));
vi.mock('../../src/messaging/wa.client', () => ({
  createWaClient: vi.fn().mockReturnValue({ sendMessage: vi.fn().mockResolvedValue(undefined) }),
}));
vi.mock('../../src/payment/mp.client', () => ({
  createMpClient: vi.fn().mockReturnValue({ createPreference: vi.fn(), getPayment: vi.fn() }),
  MpApiError: class MpApiError extends Error {
    constructor(public status: number, msg: string) { super(msg); }
  },
}));

let container: StartedTestContainer;
let pool: Pool;
let app: express.Application;
let adminToken: string;

const ADMIN_EMAIL = 'admin@test.com';
const ADMIN_PASSWORD = 'TestPass123!';
const JWT_SECRET = 'test-jwt-secret-32-chars-minimum!';

const mockConfig: BusinessConfig = {
  business: { name: 'Test Club', whatsappNumber: '+5491100000000' },
  resources: [{ id: 'cancha-1', name: 'Cancha Norte', type: 'padel' }],
  schedule: {},
  pricing: { 'cancha-1': 1500 },
  ttlMinutes: 30,
  messages: { welcome: '', menu: '', confirmation: '', expiry: '', reminder: '' },
};

beforeAll(async () => {
  container = await new GenericContainer('postgres:16-alpine')
    .withEnvironment({ POSTGRES_USER: 'test', POSTGRES_PASSWORD: 'test', POSTGRES_DB: 'testdb' })
    .withExposedPorts(5432)
    .start();

  const host = container.getHost();
  const port = container.getMappedPort(5432);
  const url = `postgresql://test:test@${host}:${port}/testdb`;
  process.env.DATABASE_URL = url;
  process.env.WA_PHONE_NUMBER_ID = 'test-phone';
  process.env.WA_ACCESS_TOKEN = 'test-token';
  process.env.ADMIN_EMAIL = ADMIN_EMAIL;
  process.env.ADMIN_PASSWORD_HASH = await bcrypt.hash(ADMIN_PASSWORD, 10);
  process.env.JWT_SECRET = JWT_SECRET;

  pool = new Pool({ connectionString: url });
  await runMigrations();
  ({ app } = createApp(mockConfig, pool));

  const res = await supertest(app)
    .post('/api/v1/auth/login')
    .send({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
  adminToken = res.body.token as string;
}, 90000);

afterAll(async () => {
  await pool.end();
  await container.stop();
});

beforeEach(async () => {
  await pool.query('DELETE FROM bookings');
  vi.clearAllMocks();
});

async function insertBooking(overrides: Partial<{ wa_id: string; status: string; date: string; time_slot: string }> = {}) {
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO bookings (id, resource_id, wa_id, date, time_slot, status, expires_at, created_at, updated_at)
     VALUES (gen_random_uuid(), 'cancha-1', $1, $2, $3, $4, NOW() + INTERVAL '1 day', NOW(), NOW())
     RETURNING id`,
    [
      overrides.wa_id ?? 'wa-test',
      overrides.date ?? '2026-08-10',
      overrides.time_slot ?? '10:00-11:30',
      overrides.status ?? 'confirmed',
    ]
  );
  return rows[0].id;
}

describe('PATCH /api/v1/admin/bookings/:id', () => {
  it('booking confirmed → cancela exitosamente (200, status=cancelled)', async () => {
    const id = await insertBooking({ status: 'confirmed' });
    const res = await supertest(app)
      .patch(`/api/v1/admin/bookings/${id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'cancelled' });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('cancelled');
  });

  it('booking already cancelled → 409 RFC 7807', async () => {
    const id = await insertBooking({ status: 'cancelled' });
    const res = await supertest(app)
      .patch(`/api/v1/admin/bookings/${id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'cancelled' });

    expect(res.status).toBe(409);
    expect(res.body.status).toBe(409);
  });

  it('id inexistente → 404 RFC 7807', async () => {
    const res = await supertest(app)
      .patch('/api/v1/admin/bookings/00000000-0000-0000-0000-000000000000')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'cancelled' });

    expect(res.status).toBe(404);
  });

  it('status no permitido → 400 RFC 7807', async () => {
    const id = await insertBooking();
    const res = await supertest(app)
      .patch(`/api/v1/admin/bookings/${id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'confirmed' });

    expect(res.status).toBe(400);
  });

  it('post-cancelación el slot queda disponible (booking no aparece en consultas pending/confirmed)', async () => {
    const id = await insertBooking({ status: 'confirmed', date: '2026-08-10', time_slot: '10:00-11:30' });
    await supertest(app)
      .patch(`/api/v1/admin/bookings/${id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'cancelled' });

    const { rows } = await pool.query(
      `SELECT * FROM bookings WHERE id = $1 AND status IN ('confirmed','pending')`,
      [id]
    );
    expect(rows).toHaveLength(0);
  });
});

describe('GET /api/v1/admin/bookings?format=csv', () => {
  it('devuelve Content-Type text/csv con attachment', async () => {
    await insertBooking();
    const res = await supertest(app)
      .get('/api/v1/admin/bookings?format=csv')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.headers['content-disposition']).toContain('attachment');
  });

  it('CSV comienza con header correcto', async () => {
    await insertBooking();
    const res = await supertest(app)
      .get('/api/v1/admin/bookings?format=csv')
      .set('Authorization', `Bearer ${adminToken}`);

    const firstLine = (res.text as string).split('\n')[0];
    expect(firstLine).toContain('id');
    expect(firstLine).toContain('resource_id');
    expect(firstLine).toContain('date');
    expect(firstLine).toContain('status');
  });

  it('CSV no contiene wa_id ni número de teléfono', async () => {
    await insertBooking({ wa_id: '5491112345678' });
    const res = await supertest(app)
      .get('/api/v1/admin/bookings?format=csv')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.text).not.toContain('5491112345678');
    expect(res.text).not.toContain('wa_id');
  });

  it('sin token → 401', async () => {
    const res = await supertest(app).get('/api/v1/admin/bookings?format=csv');
    expect(res.status).toBe(401);
  });
});
