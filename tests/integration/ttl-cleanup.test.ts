import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { GenericContainer, type StartedTestContainer } from 'testcontainers';
import { Pool } from 'pg';
import { runTtlCleanup } from '../../src/jobs/ttl-cleanup';
import { createBooking, getBookingByExternalReference } from '../../src/booking/booking.repository';
import { runMigrations } from '../../src/db/migrate';
import type { MessagingService } from '../../src/conversation/types';
import type { BusinessConfig } from '../../src/config/types';

vi.mock('../../src/shared/logger', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), fatal: vi.fn() },
}));
vi.mock('../../src/middleware/correlation-id', () => ({
  getCorrelationId: () => 'test-cid',
}));

let container: StartedTestContainer;
let pool: Pool;

const mockMessagingService: MessagingService = {
  sendMenu: vi.fn(),
  sendResourceList: vi.fn(),
  sendTimeSlotList: vi.fn(),
  sendFallbackMessage: vi.fn(),
  sendTextMessage: vi.fn(),
  sendInvalidDateMessage: vi.fn(),
  sendNoAvailabilityMessage: vi.fn(),
  sendPendingBookingReminder: vi.fn(),
  sendSlotUnavailableMessage: vi.fn(),
  sendBookingsList: vi.fn(),
  sendPaymentLink: vi.fn(),
  sendPaymentErrorMessage: vi.fn(),
  sendConfirmation: vi.fn(),
  sendExpiryNotification: vi.fn(),
  sendReminder: vi.fn(),
  sendLatePaymentMessage: vi.fn(),
};

const mockConfig: BusinessConfig = {
  business: { name: 'Club Pádel', whatsappNumber: '+5491100000000' },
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

let _slotCounter = 0;
function uniqueSlot(): { date: string; timeSlot: string } {
  const idx = _slotCounter++;
  const month = String(8 + Math.floor(idx / 20)).padStart(2, '0');
  const day = String(10 + (idx % 20)).padStart(2, '0');
  const hourStart = 8 + (idx % 8);
  const timeSlot = `${String(hourStart).padStart(2, '0')}:00-${String(hourStart + 1).padStart(2, '0')}:30`;
  return { date: `2026-${month}-${day}`, timeSlot };
}

async function createExpiredBooking(waId: string): Promise<string> {
  const { date, timeSlot } = uniqueSlot();
  const booking = await createBooking(pool, {
    resourceId: 'cancha-1',
    waId,
    date,
    timeSlot,
    expiresAt: new Date(Date.now() - 1000),
  });
  return booking.id;
}

async function createActiveBooking(waId: string): Promise<string> {
  const { date, timeSlot } = uniqueSlot();
  const booking = await createBooking(pool, {
    resourceId: 'cancha-1',
    waId,
    date,
    timeSlot,
    expiresAt: new Date(Date.now() + 30 * 60 * 1000),
  });
  return booking.id;
}

describe('ttl-cleanup: runTtlCleanup()', () => {
  it('booking expirado → status cambia a expired', async () => {
    const bookingId = await createExpiredBooking('wa-user-1');

    await runTtlCleanup(pool, mockMessagingService, mockConfig);

    const updated = await getBookingByExternalReference(pool, bookingId);
    expect(updated?.status).toBe('expired');
  });

  it('booking expirado → se envía notificación de expiración', async () => {
    await createExpiredBooking('wa-user-2');

    await runTtlCleanup(pool, mockMessagingService, mockConfig);

    expect(mockMessagingService.sendExpiryNotification).toHaveBeenCalledOnce();
  });

  it('booking activo (no expirado) → no cambia status', async () => {
    const bookingId = await createActiveBooking('wa-user-3');

    await runTtlCleanup(pool, mockMessagingService, mockConfig);

    const unchanged = await getBookingByExternalReference(pool, bookingId);
    expect(unchanged?.status).toBe('pending');
    expect(mockMessagingService.sendExpiryNotification).not.toHaveBeenCalled();
  });

  it('múltiples expirados → todos pasan a expired, una notificación por cada uno', async () => {
    await createExpiredBooking('wa-user-4');
    await createExpiredBooking('wa-user-5');
    await createExpiredBooking('wa-user-6');

    await runTtlCleanup(pool, mockMessagingService, mockConfig);

    expect(mockMessagingService.sendExpiryNotification).toHaveBeenCalledTimes(3);
  });

  it('fallo en sendExpiryNotification → no interrumpe el procesamiento de otros bookings', async () => {
    await createExpiredBooking('wa-fail-1');
    await createExpiredBooking('wa-fail-2');

    vi.mocked(mockMessagingService.sendExpiryNotification)
      .mockRejectedValueOnce(new Error('WA API error'))
      .mockResolvedValueOnce(undefined);

    await expect(runTtlCleanup(pool, mockMessagingService, mockConfig)).resolves.not.toThrow();
    expect(mockMessagingService.sendExpiryNotification).toHaveBeenCalledTimes(2);
  });

  it('booking con status confirmed → no es afectado', async () => {
    const bookingId = await createExpiredBooking('wa-confirmed-1');
    await pool.query(`UPDATE bookings SET status = 'confirmed' WHERE id = $1`, [bookingId]);

    await runTtlCleanup(pool, mockMessagingService, mockConfig);

    const unchanged = await getBookingByExternalReference(pool, bookingId);
    expect(unchanged?.status).toBe('confirmed');
    expect(mockMessagingService.sendExpiryNotification).not.toHaveBeenCalled();
  });
});
