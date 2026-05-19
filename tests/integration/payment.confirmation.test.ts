import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { GenericContainer, type StartedTestContainer } from 'testcontainers';
import { Pool } from 'pg';
import { createBooking, confirmBooking, getBookingByExternalReference } from '../../src/booking/booking.repository';
import { isEventProcessed, markEventProcessed } from '../../src/payment/idempotency.repository';
import { runMigrations } from '../../src/db/migrate';
import type { MessagingService } from '../../src/conversation/types';
import type { BusinessConfig } from '../../src/config/types';

vi.mock('../../src/shared/logger', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), fatal: vi.fn() },
}));
vi.mock('../../src/middleware/correlation-id', () => ({
  getCorrelationId: () => 'test-cid',
}));

const mockGetPayment = vi.fn();
vi.mock('../../src/payment/mp.client', () => ({
  createMpClient: vi.fn().mockReturnValue({
    createPreference: vi.fn(),
    getPayment: (...args: unknown[]) => mockGetPayment(...args),
  }),
  MpApiError: class MpApiError extends Error {
    constructor(public status: number, msg: string) { super(msg); }
  },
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
  const url = `postgresql://test:test@${host}:${port}/testdb`;
  process.env.DATABASE_URL = url;
  process.env.MP_ACCESS_TOKEN = 'TEST-token';
  pool = new Pool({ connectionString: url });
  await runMigrations();
}, 90000);

afterAll(async () => {
  await pool.end();
  await container.stop();
});

beforeEach(async () => {
  await pool.query('DELETE FROM bookings');
  await pool.query('DELETE FROM processed_events');
  vi.clearAllMocks();
});

async function createTestBooking(waId: string): Promise<string> {
  const booking = await createBooking(pool, {
    resourceId: 'cancha-1',
    waId,
    date: '2026-08-10',
    timeSlot: '10:00-11:30',
    expiresAt: new Date(Date.now() + 30 * 60 * 1000),
  });
  return booking.id;
}

describe('payment.confirmation: processPaymentWebhook()', () => {
  it('booking pending + pago approved → booking pasa a confirmed y se envía confirmación', async () => {
    const { processPaymentWebhook } = await import('../../src/payment/payment.service');
    const bookingId = await createTestBooking('wa-usuario-1');

    mockGetPayment.mockResolvedValue({
      id: 'pay-001', status: 'approved', external_reference: bookingId, transaction_amount: 1500,
    });

    await processPaymentWebhook(pool, mockConfig, mockMessagingService, { id: 'event-1', data: { id: 'pay-001' } }, 'cid-1');

    const updated = await getBookingByExternalReference(pool, bookingId);
    expect(updated?.status).toBe('confirmed');
    expect(updated?.payment_id).toBe('pay-001');
    expect(mockMessagingService.sendConfirmation).toHaveBeenCalledOnce();
  });

  it('mismo evento procesado dos veces → segundo es ignorado (idempotencia)', async () => {
    const { processPaymentWebhook } = await import('../../src/payment/payment.service');
    const bookingId = await createTestBooking('wa-usuario-2');

    mockGetPayment.mockResolvedValue({
      id: 'pay-002', status: 'approved', external_reference: bookingId, transaction_amount: 1500,
    });
    const payload = { id: 'event-2', data: { id: 'pay-002' } };

    await processPaymentWebhook(pool, mockConfig, mockMessagingService, payload, 'cid-2');
    await processPaymentWebhook(pool, mockConfig, mockMessagingService, payload, 'cid-2-dup');

    expect(mockMessagingService.sendConfirmation).toHaveBeenCalledOnce();
  });

  it('booking expired + pago approved → no cambia status, envía late payment message', async () => {
    const { processPaymentWebhook } = await import('../../src/payment/payment.service');
    const bookingId = await createTestBooking('wa-usuario-3');
    await pool.query(`UPDATE bookings SET status = 'expired' WHERE id = $1`, [bookingId]);

    mockGetPayment.mockResolvedValue({
      id: 'pay-003', status: 'approved', external_reference: bookingId, transaction_amount: 1500,
    });

    await processPaymentWebhook(pool, mockConfig, mockMessagingService, { id: 'event-3', data: { id: 'pay-003' } }, 'cid-3');

    const updated = await getBookingByExternalReference(pool, bookingId);
    expect(updated?.status).toBe('expired');
    expect(mockMessagingService.sendLatePaymentMessage).toHaveBeenCalledOnce();
    expect(mockMessagingService.sendConfirmation).not.toHaveBeenCalled();
  });
});

describe('payment.confirmation: idempotency.repository', () => {
  it('isEventProcessed → false para evento nuevo', async () => {
    expect(await isEventProcessed(pool, 'ev-nuevo', 'mercadopago')).toBe(false);
  });

  it('markEventProcessed + isEventProcessed → true', async () => {
    await markEventProcessed(pool, 'ev-marcado', 'mercadopago');
    expect(await isEventProcessed(pool, 'ev-marcado', 'mercadopago')).toBe(true);
  });

  it('confirmBooking con status pending → retorna booking confirmado', async () => {
    const bookingId = await createTestBooking('wa-test-confirm');
    const confirmed = await confirmBooking(pool, bookingId, 'pay-xyz');
    expect(confirmed).not.toBeNull();
    expect(confirmed?.status).toBe('confirmed');
    expect(confirmed?.payment_id).toBe('pay-xyz');
  });

  it('confirmBooking con booking no pending → retorna null', async () => {
    const bookingId = await createTestBooking('wa-test-nochange');
    await pool.query(`UPDATE bookings SET status = 'expired' WHERE id = $1`, [bookingId]);
    const result = await confirmBooking(pool, bookingId, 'pay-late');
    expect(result).toBeNull();
  });
});
