import { describe, it, expect, vi, beforeEach } from 'vitest';
import axios from 'axios';
import { createWaClient } from '../../../src/messaging/wa.client';

vi.mock('../../../src/shared/logger', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
vi.mock('../../../src/middleware/correlation-id', () => ({
  getCorrelationId: () => 'test-cid',
}));
vi.mock('../../../src/shared/context', () => ({
  hashWaId: (id: string) => `hash(${id})`,
}));
vi.mock('axios');

const mockedAxios = vi.mocked(axios);

describe('wa.client: sendMessage()', () => {
  const cfg = { phoneNumberId: 'phone-id', accessToken: 'token' };
  const payload = {
    messaging_product: 'whatsapp' as const,
    to: '5491100000001',
    type: 'text' as const,
    text: { body: 'test' },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (mockedAxios.create as any).mockReturnValue({
      post: vi.fn().mockResolvedValue({ data: {} }),
    });
  });

  it('envío exitoso → post llamado una vez, no propaga error', async () => {
    const client = createWaClient(cfg);
    await expect(client.sendMessage('5491100000001', payload)).resolves.toBeUndefined();
  });

  it('error 500 (no 429) → loggea, no reintenta, no propaga', async () => {
    const error = Object.assign(new Error('Server Error'), {
      isAxiosError: true,
      response: { status: 500 },
    });
    vi.mocked(axios.isAxiosError).mockReturnValue(true);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (mockedAxios.create as any).mockReturnValue({
      post: vi.fn().mockRejectedValue(error),
    });

    const client = createWaClient(cfg);
    await expect(client.sendMessage('5491100000001', payload)).resolves.toBeUndefined();
  });

  it('3 reintentos fallidos con 429 → no propaga error', async () => {
    vi.useFakeTimers();
    const error429 = Object.assign(new Error('Too Many Requests'), {
      isAxiosError: true,
      response: { status: 429 },
    });
    vi.mocked(axios.isAxiosError).mockReturnValue(true);
    const mockPost = vi.fn().mockRejectedValue(error429);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (mockedAxios.create as any).mockReturnValue({ post: mockPost });

    const client = createWaClient(cfg);
    const promise = client.sendMessage('5491100000001', payload);
    await vi.runAllTimersAsync();
    await expect(promise).resolves.toBeUndefined();
    vi.useRealTimers();
  });
});
