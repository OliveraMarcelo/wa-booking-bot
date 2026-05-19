import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { GenericContainer, type StartedTestContainer } from 'testcontainers';
import { Pool } from 'pg';
import {
  getAvailableSlots,
  createBooking,
  getUserActivePendingBooking,
  getConfirmedBookings,
} from '../../src/booking/booking.repository';
import { ConflictError } from '../../src/booking/types';
import { runMigrations } from '../../src/db/migrate';

vi.mock('../../src/shared/logger', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), fatal: vi.fn() },
}));

let container: StartedTestContainer;
let pool: Pool;

const ALL_SLOTS = ['08:00-09:30', '09:30-11:00', '11:00-12:30'];
const RESOURCE_ID = 'cancha-1';
const DATE = '2026-07-15';
const WA_ID = 'wa-test-booking';

async function insertBooking(overrides: {
  resource_id?: string;
  wa_id?: string;
  date?: string;
  time_slot?: string;
  status?: string;
  expires_at?: Date;
}): Promise<void> {
  const expiresAt = overrides.expires_at ?? new Date(Date.now() + 30 * 60 * 1000);
  await pool.query(
    `INSERT INTO bookings (id, resource_id, wa_id, date, time_slot, status, expires_at, created_at, updated_at)
     VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, NOW(), NOW())`,
    [
      overrides.resource_id ?? RESOURCE_ID,
      overrides.wa_id ?? WA_ID,
      overrides.date ?? DATE,
      overrides.time_slot ?? ALL_SLOTS[0],
      overrides.status ?? 'confirmed',
      expiresAt,
    ]
  );
}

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
}, 90000);

afterAll(async () => {
  await pool.end();
  await container.stop();
});

beforeEach(async () => {
  await pool.query('DELETE FROM bookings');
});

describe('booking.repository: getAvailableSlots', () => {
  it('sin reservas → retorna todos los slots', async () => {
    const available = await getAvailableSlots(pool, RESOURCE_ID, DATE, ALL_SLOTS);
    expect(available).toEqual(ALL_SLOTS);
  });

  it('con un slot confirmed → no lo incluye', async () => {
    await insertBooking({ time_slot: ALL_SLOTS[0], status: 'confirmed' });
    const available = await getAvailableSlots(pool, RESOURCE_ID, DATE, ALL_SLOTS);
    expect(available).not.toContain(ALL_SLOTS[0]);
    expect(available).toHaveLength(2);
  });

  it('con un slot pending → no lo incluye', async () => {
    await insertBooking({ time_slot: ALL_SLOTS[1], status: 'pending' });
    const available = await getAvailableSlots(pool, RESOURCE_ID, DATE, ALL_SLOTS);
    expect(available).not.toContain(ALL_SLOTS[1]);
    expect(available).toHaveLength(2);
  });

  it('con slots expired/cancelled → los incluye (pueden re-reservarse)', async () => {
    await insertBooking({ time_slot: ALL_SLOTS[0], status: 'expired' });
    await insertBooking({ time_slot: ALL_SLOTS[1], status: 'cancelled' });
    const available = await getAvailableSlots(pool, RESOURCE_ID, DATE, ALL_SLOTS);
    expect(available).toContain(ALL_SLOTS[0]);
    expect(available).toContain(ALL_SLOTS[1]);
  });

  it('todos confirmed → retorna array vacío', async () => {
    for (const slot of ALL_SLOTS) {
      await insertBooking({ time_slot: slot, status: 'confirmed' });
    }
    const available = await getAvailableSlots(pool, RESOURCE_ID, DATE, ALL_SLOTS);
    expect(available).toHaveLength(0);
  });
});

describe('booking.repository: createBooking', () => {
  it('crea booking exitosamente con status pending', async () => {
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
    const booking = await createBooking(pool, {
      resourceId: RESOURCE_ID,
      waId: WA_ID,
      date: DATE,
      timeSlot: ALL_SLOTS[0],
      expiresAt,
    });
    expect(booking.id).toBeTruthy();
    expect(booking.status).toBe('pending');
    expect(booking.resource_id).toBe(RESOURCE_ID);
    expect(booking.time_slot).toBe(ALL_SLOTS[0]);
  });

  it('crear dos bookings para mismo slot → segundo lanza ConflictError', async () => {
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
    const input = { resourceId: RESOURCE_ID, waId: WA_ID, date: DATE, timeSlot: ALL_SLOTS[0], expiresAt };

    await createBooking(pool, input);
    await expect(createBooking(pool, { ...input, waId: 'wa-otro-usuario' })).rejects.toBeInstanceOf(ConflictError);
  });
});

describe('booking.repository: getUserActivePendingBooking', () => {
  it('con booking pending activo → lo retorna', async () => {
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
    await createBooking(pool, {
      resourceId: RESOURCE_ID,
      waId: WA_ID,
      date: DATE,
      timeSlot: ALL_SLOTS[0],
      expiresAt,
    });
    const found = await getUserActivePendingBooking(pool, WA_ID);
    expect(found).not.toBeNull();
    expect(found?.status).toBe('pending');
  });

  it('con booking pending expirado → retorna null', async () => {
    const expired = new Date(Date.now() - 60 * 1000);
    await pool.query(
      `INSERT INTO bookings (id, resource_id, wa_id, date, time_slot, status, expires_at, created_at, updated_at)
       VALUES (gen_random_uuid(), $1, $2, $3, $4, 'pending', $5, NOW(), NOW())`,
      [RESOURCE_ID, WA_ID, DATE, ALL_SLOTS[1], expired]
    );
    const found = await getUserActivePendingBooking(pool, WA_ID);
    expect(found).toBeNull();
  });

  it('sin bookings → retorna null', async () => {
    const found = await getUserActivePendingBooking(pool, 'wa-sin-reservas');
    expect(found).toBeNull();
  });
});

describe('booking.repository: getConfirmedBookings', () => {
  it('retorna reservas confirmed futuras ordenadas por fecha', async () => {
    await insertBooking({ date: '2026-08-10', time_slot: ALL_SLOTS[1], status: 'confirmed' });
    await insertBooking({ date: '2026-07-20', time_slot: ALL_SLOTS[0], status: 'confirmed' });
    const bookings = await getConfirmedBookings(pool, WA_ID);
    expect(bookings).toHaveLength(2);
    expect(bookings[0].date).toBe('2026-07-20');
    expect(bookings[1].date).toBe('2026-08-10');
  });

  it('sin reservas confirmed → retorna array vacío', async () => {
    const bookings = await getConfirmedBookings(pool, WA_ID);
    expect(bookings).toHaveLength(0);
  });

  it('no retorna reservas con status distinto de confirmed', async () => {
    await insertBooking({ status: 'pending' });
    await insertBooking({ time_slot: ALL_SLOTS[1], status: 'expired' });
    const bookings = await getConfirmedBookings(pool, WA_ID);
    expect(bookings).toHaveLength(0);
  });
});
