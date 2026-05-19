import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { GenericContainer, type StartedTestContainer } from 'testcontainers';
import { Pool } from 'pg';
import supertest from 'supertest';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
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
}, 90000);

afterAll(async () => {
  await pool.end();
  await container.stop();
});

beforeEach(async () => {
  await pool.query('DELETE FROM bookings');
  vi.clearAllMocks();
});

async function getAdminToken(): Promise<string> {
  const res = await supertest(app)
    .post('/api/v1/auth/login')
    .send({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
  return res.body.token as string;
}

describe('POST /api/v1/auth/login', () => {
  it('credenciales válidas → 200 + token JWT con claims correctos', async () => {
    const res = await supertest(app)
      .post('/api/v1/auth/login')
      .send({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD });

    expect(res.status).toBe(200);
    expect(res.body.token).toBeDefined();
    expect(res.body.expiresIn).toBe(86400);

    const payload = jwt.verify(res.body.token, JWT_SECRET) as { email: string; role: string };
    expect(payload.email).toBe(ADMIN_EMAIL);
    expect(payload.role).toBe('admin');
  });

  it('password incorrecto → 401 RFC 7807 con mensaje genérico', async () => {
    const res = await supertest(app)
      .post('/api/v1/auth/login')
      .send({ email: ADMIN_EMAIL, password: 'WrongPass!' });

    expect(res.status).toBe(401);
    expect(res.body.status).toBe(401);
    expect(res.body.detail).toBe('Invalid credentials');
  });

  it('email inexistente → 401 (mismo mensaje que password incorrecto)', async () => {
    const res = await supertest(app)
      .post('/api/v1/auth/login')
      .send({ email: 'notexist@test.com', password: ADMIN_PASSWORD });

    expect(res.status).toBe(401);
    expect(res.body.detail).toBe('Invalid credentials');
  });

  it('body incompleto (sin password) → 400', async () => {
    const res = await supertest(app)
      .post('/api/v1/auth/login')
      .send({ email: ADMIN_EMAIL });

    expect(res.status).toBe(400);
  });
});

describe('JWT middleware — /api/v1/admin/bookings', () => {
  it('sin token → 401 RFC 7807', async () => {
    const res = await supertest(app).get('/api/v1/admin/bookings');
    expect(res.status).toBe(401);
    expect(res.body.status).toBe(401);
  });

  it('token inválido → 401', async () => {
    const res = await supertest(app)
      .get('/api/v1/admin/bookings')
      .set('Authorization', 'Bearer invalid.token.here');
    expect(res.status).toBe(401);
  });

  it('token vencido → 401', async () => {
    const expired = jwt.sign({ sub: 'admin', email: ADMIN_EMAIL, role: 'admin' }, JWT_SECRET, { expiresIn: '0s' });
    const res = await supertest(app)
      .get('/api/v1/admin/bookings')
      .set('Authorization', `Bearer ${expired}`);
    expect(res.status).toBe(401);
  });

  it('token válido → 200', async () => {
    const token = await getAdminToken();
    const res = await supertest(app)
      .get('/api/v1/admin/bookings')
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
  });
});

describe('GET /api/v1/admin/bookings', () => {
  it('sin filtros → devuelve lista con meta', async () => {
    const token = await getAdminToken();
    await pool.query(
      `INSERT INTO bookings (id, resource_id, wa_id, date, time_slot, status, expires_at, created_at, updated_at)
       VALUES (gen_random_uuid(), 'cancha-1', 'wa-123', '2026-08-10', '10:00-11:30', 'confirmed', NOW() + INTERVAL '1 day', NOW(), NOW())`
    );

    const res = await supertest(app)
      .get('/api/v1/admin/bookings')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.meta.total).toBe(1);
    expect(res.body.meta.page).toBe(1);
  });

  it('wa_id en respuesta es hash SHA-256, no número real', async () => {
    const token = await getAdminToken();
    await pool.query(
      `INSERT INTO bookings (id, resource_id, wa_id, date, time_slot, status, expires_at, created_at, updated_at)
       VALUES (gen_random_uuid(), 'cancha-1', '5491112345678', '2026-08-11', '12:00-13:30', 'pending', NOW() + INTERVAL '1 day', NOW(), NOW())`
    );

    const res = await supertest(app)
      .get('/api/v1/admin/bookings')
      .set('Authorization', `Bearer ${token}`);

    const waId = res.body.data[0].wa_id as string;
    expect(waId).toHaveLength(64); // SHA-256 hex
    expect(waId).not.toContain('5491112345678');
  });

  it('filtro ?status=confirmed → solo confirmed', async () => {
    const token = await getAdminToken();
    await pool.query(
      `INSERT INTO bookings (id, resource_id, wa_id, date, time_slot, status, expires_at, created_at, updated_at)
       VALUES (gen_random_uuid(), 'cancha-1', 'wa-a', '2026-08-10', '08:00-09:30', 'confirmed', NOW() + INTERVAL '1 day', NOW(), NOW()),
              (gen_random_uuid(), 'cancha-1', 'wa-b', '2026-08-10', '10:00-11:30', 'pending', NOW() + INTERVAL '1 hour', NOW(), NOW())`
    );

    const res = await supertest(app)
      .get('/api/v1/admin/bookings?status=confirmed')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.data.every((b: { status: string }) => b.status === 'confirmed')).toBe(true);
  });
});

describe('GET /api/v1/admin/bookings/:id', () => {
  it('id existente → 200 con detalle completo', async () => {
    const token = await getAdminToken();
    const { rows } = await pool.query<{ id: string }>(
      `INSERT INTO bookings (id, resource_id, wa_id, date, time_slot, status, expires_at, created_at, updated_at)
       VALUES (gen_random_uuid(), 'cancha-1', 'wa-detail', '2026-08-15', '09:00-10:30', 'confirmed', NOW() + INTERVAL '1 day', NOW(), NOW())
       RETURNING id`
    );
    const bookingId = rows[0].id;

    const res = await supertest(app)
      .get(`/api/v1/admin/bookings/${bookingId}`)
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.id).toBe(bookingId);
    expect(res.body.status).toBe('confirmed');
  });

  it('id inexistente → 404 RFC 7807', async () => {
    const token = await getAdminToken();
    const res = await supertest(app)
      .get('/api/v1/admin/bookings/00000000-0000-0000-0000-000000000000')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(404);
    expect(res.body.status).toBe(404);
  });
});
