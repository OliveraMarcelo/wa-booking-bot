import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { GenericContainer, type StartedTestContainer } from 'testcontainers';
import { Pool } from 'pg';
import { createBooking } from '../../src/booking/booking.repository';
import { ConflictError } from '../../src/booking/types';
import { runMigrations } from '../../src/db/migrate';

vi.mock('../../src/shared/logger', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), fatal: vi.fn() },
}));

let container: StartedTestContainer;
let pool: Pool;

beforeAll(async () => {
  container = await new GenericContainer('postgres:16-alpine')
    .withEnvironment({ POSTGRES_USER: 'test', POSTGRES_PASSWORD: 'test', POSTGRES_DB: 'testdb' })
    .withExposedPorts(5432)
    .start();

  const host = container.getHost();
  const port = container.getMappedPort(5432);
  const url = `postgresql://test:test@${host}:${port}/testdb`;
  process.env.DATABASE_URL = url;
  pool = new Pool({ connectionString: url });
  await runMigrations();
}, 120000);

afterAll(async () => {
  await pool.end();
  await container.stop();
});

beforeEach(async () => {
  await pool.query('DELETE FROM bookings');
});

describe('race condition: creación concurrente del mismo slot', () => {
  it('dos createBooking concurrentes para el mismo slot → exactamente 1 éxito y 1 ConflictError', async () => {
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
    const input1 = {
      resourceId: 'cancha-1',
      waId: 'wa-usuario-1',
      date: '2026-08-01',
      timeSlot: '10:00-11:30',
      expiresAt,
    };
    const input2 = {
      resourceId: 'cancha-1',
      waId: 'wa-usuario-2',
      date: '2026-08-01',
      timeSlot: '10:00-11:30',
      expiresAt,
    };

    const results = await Promise.allSettled([createBooking(pool, input1), createBooking(pool, input2)]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(ConflictError);

    const { rows } = await pool.query(
      `SELECT COUNT(*) FROM bookings WHERE resource_id = 'cancha-1' AND date = '2026-08-01' AND time_slot = '10:00-11:30' AND status = 'pending'`
    );
    expect(rows[0].count).toBe('1');
  });

  it('múltiples usuarios intentan el mismo slot → solo 1 booking creado', async () => {
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
    const concurrency = 5;
    const inputs = Array.from({ length: concurrency }, (_, i) => ({
      resourceId: 'cancha-2',
      waId: `wa-usuario-${i}`,
      date: '2026-08-02',
      timeSlot: '09:00-10:30',
      expiresAt,
    }));

    const results = await Promise.allSettled(inputs.map((input) => createBooking(pool, input)));

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(concurrency - 1);
    rejected.forEach((r) => {
      expect((r as PromiseRejectedResult).reason).toBeInstanceOf(ConflictError);
    });
  });
});
