import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Pool } from 'pg';

vi.mock('../../../src/shared/logger', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), fatal: vi.fn() },
}));
vi.mock('../../../src/middleware/correlation-id', () => ({
  getCorrelationId: () => 'test-cid',
}));

const mockFindBookingById = vi.fn();
const mockCancelBooking = vi.fn();

vi.mock('../../../src/booking/booking.repository', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../../src/booking/booking.repository')>();
  return {
    ...original,
    findBookingById: (...args: unknown[]) => mockFindBookingById(...args),
    cancelBooking: (...args: unknown[]) => mockCancelBooking(...args),
  };
});

const mockPool = {} as Pool;
const WA_ID = '5491100000001';
const BOOKING_ID = 'booking-uuid-123';

function makeBooking(overrides: Partial<{ wa_id: string; status: string }> = {}) {
  return {
    id: BOOKING_ID,
    wa_id: overrides.wa_id ?? WA_ID,
    resource_id: 'cancha-1',
    date: '2026-08-10',
    time_slot: '10:00-11:30',
    status: overrides.status ?? 'confirmed',
    payment_id: null,
    preference_id: null,
    expires_at: new Date(),
    created_at: new Date(),
    updated_at: new Date(),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockCancelBooking.mockResolvedValue(makeBooking({ status: 'cancelled' }));
});

describe('cancelBookingByUser()', () => {
  it('cancelar reserva propia confirmed → retorna "cancelled"', async () => {
    mockFindBookingById.mockResolvedValue(makeBooking({ status: 'confirmed' }));
    const { cancelBookingByUser } = await import('../../../src/booking/booking.service');

    const result = await cancelBookingByUser(mockPool, BOOKING_ID, WA_ID);
    expect(result).toBe('cancelled');
    expect(mockCancelBooking).toHaveBeenCalledWith(mockPool, BOOKING_ID);
  });

  it('cancelar reserva pending → retorna "cancelled"', async () => {
    mockFindBookingById.mockResolvedValue(makeBooking({ status: 'pending' }));
    const { cancelBookingByUser } = await import('../../../src/booking/booking.service');

    const result = await cancelBookingByUser(mockPool, BOOKING_ID, WA_ID);
    expect(result).toBe('cancelled');
  });

  it('reserva de otro usuario → retorna "forbidden"', async () => {
    mockFindBookingById.mockResolvedValue(makeBooking({ wa_id: '5491199999999' }));
    const { cancelBookingByUser } = await import('../../../src/booking/booking.service');

    const result = await cancelBookingByUser(mockPool, BOOKING_ID, WA_ID);
    expect(result).toBe('forbidden');
    expect(mockCancelBooking).not.toHaveBeenCalled();
  });

  it('reserva ya cancelada → retorna "already-inactive"', async () => {
    mockFindBookingById.mockResolvedValue(makeBooking({ status: 'cancelled' }));
    const { cancelBookingByUser } = await import('../../../src/booking/booking.service');

    const result = await cancelBookingByUser(mockPool, BOOKING_ID, WA_ID);
    expect(result).toBe('already-inactive');
    expect(mockCancelBooking).not.toHaveBeenCalled();
  });

  it('reserva expirada → retorna "already-inactive"', async () => {
    mockFindBookingById.mockResolvedValue(makeBooking({ status: 'expired' }));
    const { cancelBookingByUser } = await import('../../../src/booking/booking.service');

    const result = await cancelBookingByUser(mockPool, BOOKING_ID, WA_ID);
    expect(result).toBe('already-inactive');
  });

  it('reserva inexistente → retorna "not-found"', async () => {
    mockFindBookingById.mockResolvedValue(null);
    const { cancelBookingByUser } = await import('../../../src/booking/booking.service');

    const result = await cancelBookingByUser(mockPool, BOOKING_ID, WA_ID);
    expect(result).toBe('not-found');
    expect(mockCancelBooking).not.toHaveBeenCalled();
  });
});
