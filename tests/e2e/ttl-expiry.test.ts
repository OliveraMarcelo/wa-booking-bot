import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { startE2EInfra, stopE2EInfra, E2E_CONFIG, type E2EContext } from './setup';
import { runTtlCleanup } from '../../src/jobs/ttl-cleanup';
import { createBooking, getBookingByExternalReference } from '../../src/booking/booking.repository';
import type { MessagingService } from '../../src/conversation/types';

vi.mock('../../src/shared/logger', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), fatal: vi.fn() },
}));
vi.mock('../../src/middleware/correlation-id', () => ({
  getCorrelationId: () => 'e2e-cid',
  correlationIdMiddleware: (_r: unknown, _s: unknown, n: () => void) => n(),
  asyncLocalStorage: { getStore: () => undefined },
}));
vi.mock('../../src/payment/mp.client', () => ({
  createMpClient: vi.fn().mockReturnValue({
    createPreference: vi.fn(),
    getPayment: vi.fn(),
  }),
  MpApiError: class MpApiError extends Error {
    constructor(public status: number, msg: string) { super(msg); }
  },
}));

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

let ctx: E2EContext;

beforeAll(async () => {
  ctx = await startE2EInfra();
}, 120000);

afterAll(async () => {
  await stopE2EInfra(ctx);
});

beforeEach(async () => {
  await ctx.pool.query('DELETE FROM bookings');
  vi.clearAllMocks();
});

describe('E2E: TTL expiry + notificación', () => {
  it('booking expirado → runTtlCleanup lo marca expired y notifica', async () => {
    const booking = await createBooking(ctx.pool, {
      resourceId: 'cancha-1',
      waId: 'wa-ttl-1',
      date: '2026-08-10',
      timeSlot: '10:00-11:30',
      expiresAt: new Date(Date.now() - 5000), // expirado hace 5 segundos
    });

    await runTtlCleanup(ctx.pool, mockMessagingService, E2E_CONFIG);

    const updated = await getBookingByExternalReference(ctx.pool, booking.id);
    expect(updated?.status).toBe('expired');
    expect(mockMessagingService.sendExpiryNotification).toHaveBeenCalledOnce();
    expect(mockMessagingService.sendExpiryNotification).toHaveBeenCalledWith('wa-ttl-1', expect.objectContaining({ id: booking.id }));
  });

  it('múltiples bookings expirados → todos procesados en una corrida', async () => {
    await Promise.all([
      createBooking(ctx.pool, {
        resourceId: 'cancha-1', waId: 'wa-ttl-2', date: '2026-08-11',
        timeSlot: '08:00-09:30', expiresAt: new Date(Date.now() - 1000),
      }),
      createBooking(ctx.pool, {
        resourceId: 'cancha-1', waId: 'wa-ttl-3', date: '2026-08-12',
        timeSlot: '08:00-09:30', expiresAt: new Date(Date.now() - 2000),
      }),
    ]);

    await runTtlCleanup(ctx.pool, mockMessagingService, E2E_CONFIG);

    const { rows } = await ctx.pool.query("SELECT COUNT(*) FROM bookings WHERE status = 'expired'");
    expect(rows[0].count).toBe('2');
    expect(mockMessagingService.sendExpiryNotification).toHaveBeenCalledTimes(2);
  });

  it('booking activo no es afectado por el job', async () => {
    const booking = await createBooking(ctx.pool, {
      resourceId: 'cancha-1',
      waId: 'wa-ttl-active',
      date: '2026-08-13',
      timeSlot: '10:00-11:30',
      expiresAt: new Date(Date.now() + 60 * 60 * 1000), // expira en 1 hora
    });

    await runTtlCleanup(ctx.pool, mockMessagingService, E2E_CONFIG);

    const unchanged = await getBookingByExternalReference(ctx.pool, booking.id);
    expect(unchanged?.status).toBe('pending');
    expect(mockMessagingService.sendExpiryNotification).not.toHaveBeenCalled();
  });
});
