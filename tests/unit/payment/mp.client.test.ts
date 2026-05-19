import { describe, it, expect, vi, beforeEach } from 'vitest';
import axios from 'axios';
import { createMpClient, MpApiError } from '../../../src/payment/mp.client';

vi.mock('../../../src/shared/logger', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), fatal: vi.fn() },
}));
vi.mock('../../../src/middleware/correlation-id', () => ({
  getCorrelationId: () => 'test-cid',
}));
vi.mock('axios');

const mockAxiosCreate = vi.mocked(axios.create);
const mockPost = vi.fn();
const mockGet = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  mockAxiosCreate.mockReturnValue({ post: mockPost, get: mockGet } as never);
});

describe('mp.client: createPreference()', () => {
  it('POST exitoso → retorna preference con id e init_point', async () => {
    mockPost.mockResolvedValue({
      data: { id: 'pref-123', init_point: 'https://mp.com/checkout/123', sandbox_init_point: 'https://sandbox.mp.com/123' },
    });

    const client = createMpClient('test-token');
    const result = await client.createPreference({
      bookingId: 'booking-uuid',
      title: 'Cancha Norte - 15/06/2026',
      unitPrice: 1500,
      expirationDate: '2026-06-15T10:00:00Z',
    });

    expect(result.id).toBe('pref-123');
    expect(result.init_point).toBe('https://mp.com/checkout/123');
  });

  it('respuesta 500 de MP → lanza MpApiError con status 500', async () => {
    const axiosError = Object.assign(new Error('Server Error'), {
      isAxiosError: true,
      response: { status: 500 },
      code: undefined,
    });
    vi.mocked(axios.isAxiosError).mockReturnValue(true);
    mockPost.mockRejectedValue(axiosError);

    const client = createMpClient('test-token');
    await expect(
      client.createPreference({ bookingId: 'b', title: 'T', unitPrice: 100, expirationDate: '2026-01-01T00:00:00Z' })
    ).rejects.toBeInstanceOf(MpApiError);
  });

  it('timeout (ECONNABORTED) → lanza MpApiError', async () => {
    const timeoutError = Object.assign(new Error('timeout'), {
      isAxiosError: true,
      response: undefined,
      code: 'ECONNABORTED',
    });
    vi.mocked(axios.isAxiosError).mockReturnValue(true);
    mockPost.mockRejectedValue(timeoutError);

    const client = createMpClient('test-token', 100);
    await expect(
      client.createPreference({ bookingId: 'b', title: 'T', unitPrice: 100, expirationDate: '2026-01-01T00:00:00Z' })
    ).rejects.toBeInstanceOf(MpApiError);
  });

  it('verifica que Authorization header usa el token correcto', () => {
    createMpClient('mi-token-secreto');
    expect(mockAxiosCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer mi-token-secreto' }),
      })
    );
  });
});

describe('mp.client: getPayment()', () => {
  it('GET exitoso → retorna detalles del pago', async () => {
    mockGet.mockResolvedValue({
      data: { id: 12345, status: 'approved', external_reference: 'booking-uuid', transaction_amount: 1500 },
    });

    const client = createMpClient('test-token');
    const result = await client.getPayment('12345');

    expect(result.status).toBe('approved');
    expect(result.external_reference).toBe('booking-uuid');
  });

  it('error en getPayment → lanza MpApiError', async () => {
    vi.mocked(axios.isAxiosError).mockReturnValue(true);
    mockGet.mockRejectedValue(Object.assign(new Error('Not Found'), { response: { status: 404 } }));

    const client = createMpClient('test-token');
    await expect(client.getPayment('999')).rejects.toBeInstanceOf(MpApiError);
  });
});
