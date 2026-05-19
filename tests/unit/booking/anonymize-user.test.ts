import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Pool } from 'pg';

vi.mock('../../../src/shared/logger', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), fatal: vi.fn() },
}));
vi.mock('../../../src/middleware/correlation-id', () => ({
  getCorrelationId: () => 'test-cid',
}));

const mockAnonymizeBookings = vi.fn();
const mockDeleteConversationState = vi.fn();

vi.mock('../../../src/booking/booking.repository', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../../src/booking/booking.repository')>();
  return { ...original, anonymizeBookings: (...args: unknown[]) => mockAnonymizeBookings(...args) };
});

vi.mock('../../../src/conversation/state.repository', () => ({
  deleteConversationState: (...args: unknown[]) => mockDeleteConversationState(...args),
}));

const mockPool = {} as Pool;

beforeEach(() => {
  vi.clearAllMocks();
  mockAnonymizeBookings.mockResolvedValue(2);
  mockDeleteConversationState.mockResolvedValue(1);
});

describe('anonymizeUserData()', () => {
  it('llama a anonymizeBookings y deleteConversationState con el waId correcto', async () => {
    const { anonymizeUserData } = await import('../../../src/booking/booking.service');
    await anonymizeUserData(mockPool, '5491100000001');

    expect(mockAnonymizeBookings).toHaveBeenCalledWith(mockPool, '5491100000001');
    expect(mockDeleteConversationState).toHaveBeenCalledWith(mockPool, '5491100000001');
  });

  it('ejecuta anonymizeBookings y deleteConversationState en paralelo (ambas se llaman)', async () => {
    const { anonymizeUserData } = await import('../../../src/booking/booking.service');
    await anonymizeUserData(mockPool, '5491100000002');

    expect(mockAnonymizeBookings).toHaveBeenCalledOnce();
    expect(mockDeleteConversationState).toHaveBeenCalledOnce();
  });

  it('no lanza si ambas operaciones son exitosas', async () => {
    const { anonymizeUserData } = await import('../../../src/booking/booking.service');
    await expect(anonymizeUserData(mockPool, '5491100000003')).resolves.not.toThrow();
  });
});
