import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { GenericContainer, type StartedTestContainer } from 'testcontainers';
import { Pool } from 'pg';
import { runMigrations } from '../../src/db/migrate';
import { createBooking, getBookingByExternalReference } from '../../src/booking/booking.repository';
import { cancelBookingByUser } from '../../src/booking/booking.service';

vi.mock('../../src/shared/logger', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), fatal: vi.fn() },
}));
vi.mock('../../src/middleware/correlation-id', () => ({
  getCorrelationId: () => 'test-cid',
}));

let container: StartedTestContainer;
let pool: Pool;

const WA_ID = 'wa-reschedule-user';

beforeAll(async () => {
  container = await new GenericContainer('postgres:16-alpine')
    .withEnvironment({ POSTGRES_USER: 'test', POSTGRES_PASSWORD: 'test', POSTGRES_DB: 'testdb' })
    .withExposedPorts(5432)
    .start();

  const host = container.getHost();
  const port = container.getMappedPort(5432);
  process.env.DATABASE_URL = `postgresql://test:test@${host}:${port}/testdb`;
  pool = new Pool({ connectionString: process.env.DATABASE_URL });
  await runMigrations();
}, 90000);

afterAll(async () => {
  await pool.end();
  await container.stop();
});

beforeEach(async () => {
  await pool.query('DELETE FROM bookings');
  vi.clearAllMocks();
});

describe('cancelBookingByUser() — integración', () => {
  it('cancelar reserva propia → status pasa a cancelled en DB', async () => {
    const booking = await createBooking(pool, {
      resourceId: 'cancha-1', waId: WA_ID, date: '2026-09-01',
      timeSlot: '10:00-11:30', expiresAt: new Date(Date.now() + 30 * 60 * 1000),
    });

    const result = await cancelBookingByUser(pool, booking.id, WA_ID);
    expect(result).toBe('cancelled');

    const updated = await getBookingByExternalReference(pool, booking.id);
    expect(updated?.status).toBe('cancelled');
  });

  it('post-cancelación el slot queda libre para otra reserva', async () => {
    const booking = await createBooking(pool, {
      resourceId: 'cancha-1', waId: WA_ID, date: '2026-09-02',
      timeSlot: '10:00-11:30', expiresAt: new Date(Date.now() + 30 * 60 * 1000),
    });

    await cancelBookingByUser(pool, booking.id, WA_ID);

    // Otra persona puede reservar el mismo slot
    const newBooking = await createBooking(pool, {
      resourceId: 'cancha-1', waId: 'wa-otro-usuario', date: '2026-09-02',
      timeSlot: '10:00-11:30', expiresAt: new Date(Date.now() + 30 * 60 * 1000),
    });
    expect(newBooking.id).toBeDefined();
    expect(newBooking.status).toBe('pending');
  });

  it('reprogramación: cancelar original + crear nueva reserva', async () => {
    const original = await createBooking(pool, {
      resourceId: 'cancha-1', waId: WA_ID, date: '2026-09-03',
      timeSlot: '10:00-11:30', expiresAt: new Date(Date.now() + 30 * 60 * 1000),
    });

    // Crear nueva reserva en slot diferente
    const newBooking = await createBooking(pool, {
      resourceId: 'cancha-1', waId: WA_ID, date: '2026-09-10',
      timeSlot: '12:00-13:30', expiresAt: new Date(Date.now() + 30 * 60 * 1000),
    });

    // Cancelar la original
    const cancelResult = await cancelBookingByUser(pool, original.id, WA_ID);
    expect(cancelResult).toBe('cancelled');

    // Verificar estado final
    const originalUpdated = await getBookingByExternalReference(pool, original.id);
    const newBookingUpdated = await getBookingByExternalReference(pool, newBooking.id);

    expect(originalUpdated?.status).toBe('cancelled');
    expect(newBookingUpdated?.status).toBe('pending');
  });

  it('cancelar reserva de otro usuario → forbidden, original no cambia', async () => {
    const booking = await createBooking(pool, {
      resourceId: 'cancha-1', waId: WA_ID, date: '2026-09-04',
      timeSlot: '08:00-09:30', expiresAt: new Date(Date.now() + 30 * 60 * 1000),
    });

    const result = await cancelBookingByUser(pool, booking.id, 'wa-otro');
    expect(result).toBe('forbidden');

    const unchanged = await getBookingByExternalReference(pool, booking.id);
    expect(unchanged?.status).toBe('pending');
  });
});
