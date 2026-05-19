import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../../app';

vi.mock('../../shared/logger', () => ({
  default: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    fatal: vi.fn(),
  },
}));

vi.mock('../../db/pool', () => ({
  pool: {
    query: vi.fn(),
    on: vi.fn(),
  },
}));

const MOCK_CONFIG = {
  business: { name: 'Test', whatsappNumber: '+5491100000000' },
  resources: [],
  schedule: {},
  pricing: {},
  ttlMinutes: 30,
  messages: { welcome: '', menu: '', confirmation: '', expiry: '', reminder: '' },
};

describe('GET /health', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let app: any;

  beforeEach(async () => {
    vi.clearAllMocks();
    ({ app } = createApp(MOCK_CONFIG));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('retorna 200 con status ok cuando la DB está disponible', async () => {
    const { pool } = await import('../../db/pool');
    vi.mocked(pool.query).mockResolvedValue({ rows: [{ '?column?': 1 }] } as never);

    const res = await request(app).get('/health');

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.db).toBe('connected');
    expect(typeof res.body.uptime).toBe('number');
  });

  it('retorna 503 cuando la DB falla', async () => {
    const { pool } = await import('../../db/pool');
    vi.mocked(pool.query).mockRejectedValue(new Error('Connection refused'));

    const res = await request(app).get('/health');

    expect(res.status).toBe(503);
    expect(res.body.status).toBe('degraded');
    expect(res.body.db).toBe('disconnected');
  });

  it('retorna 503 cuando la DB hace timeout', async () => {
    // Timeout corto para el test via env var (ver HEALTH_DB_TIMEOUT_MS en router.ts)
    process.env.HEALTH_DB_TIMEOUT_MS = '50';
    vi.resetModules();
    const { createApp: createFreshApp } = await import('../../app');
    const { app: freshApp } = createFreshApp(MOCK_CONFIG);

    const { pool } = await import('../../db/pool');
    vi.mocked(pool.query).mockImplementation(() => new Promise(() => {}));

    const res = await request(freshApp).get('/health');

    delete process.env.HEALTH_DB_TIMEOUT_MS;
    expect(res.status).toBe(503);
    expect(res.body.db).toBe('disconnected');
  }, 3000);
});
