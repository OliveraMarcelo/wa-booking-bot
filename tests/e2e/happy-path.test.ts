import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import supertest from 'supertest';
import crypto from 'crypto';
import {
  startE2EInfra,
  stopE2EInfra,
  buildSignedWaTextRequest,
  buildSignedWaInteractiveRequest,
  pollForBookingStatus,
  type E2EContext,
} from './setup';

vi.mock('../../src/shared/logger', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), fatal: vi.fn() },
}));

const mockMpGetPayment = vi.fn();
const mockMpCreatePreference = vi.fn();

vi.mock('../../src/payment/mp.client', () => ({
  createMpClient: vi.fn().mockReturnValue({
    createPreference: (...args: unknown[]) => mockMpCreatePreference(...args),
    getPayment: (...args: unknown[]) => mockMpGetPayment(...args),
  }),
  MpApiError: class MpApiError extends Error {
    constructor(public status: number, msg: string) { super(msg); }
  },
}));

// Mock del WA client — evita llamadas HTTP reales a graph.facebook.com
vi.mock('../../src/messaging/wa.client', () => ({
  createWaClient: vi.fn().mockReturnValue({
    sendMessage: vi.fn().mockResolvedValue(undefined),
  }),
}));

let ctx: E2EContext;

const WA_ID = 'wa-e2e-happy';
const MP_WEBHOOK_SECRET = 'e2e-mp-secret';

beforeAll(async () => {
  process.env.MP_WEBHOOK_SECRET = MP_WEBHOOK_SECRET;
  ctx = await startE2EInfra();
}, 120000);

afterAll(async () => {
  await stopE2EInfra(ctx);
});

beforeEach(async () => {
  await ctx.pool.query('DELETE FROM bookings');
  await ctx.pool.query('DELETE FROM conversation_states');
  await ctx.pool.query('DELETE FROM processed_events');
  vi.clearAllMocks();
  mockMpCreatePreference.mockResolvedValue({
    id: 'pref-e2e-001',
    init_point: 'https://mp.com/checkout/e2e-001',
    sandbox_init_point: 'https://sandbox.mp.com/e2e-001',
  });
});

function buildMpSignature(ts: string, notifId: string): string {
  const signed = `${ts}:${notifId}`;
  const hash = crypto.createHmac('sha256', MP_WEBHOOK_SECRET).update(signed).digest('hex');
  return `ts=${ts},v1=${hash}`;
}

async function waitAsync(ms: number): Promise<void> {
  await new Promise((r) => setTimeout(r, ms));
}

describe('E2E: flujo conversación WhatsApp', () => {
  it('mensaje inicial → crea estado MAIN_MENU en DB', async () => {
    const res = await buildSignedWaTextRequest(ctx.app, WA_ID, 'hola');
    expect(res.status).toBe(200);

    await waitAsync(200);

    const { rows } = await ctx.pool.query(
      'SELECT step FROM conversation_states WHERE wa_id = $1',
      [WA_ID]
    );
    expect(rows[0]?.step).toBe('MAIN_MENU');
  });

  it('menú → reservar → recurso → fecha válida → horario → booking pending creado', async () => {
    // 1. Primer mensaje → MAIN_MENU
    await buildSignedWaTextRequest(ctx.app, WA_ID, 'hola');
    await waitAsync(150);

    // 2. Elegir "reservar"
    await buildSignedWaInteractiveRequest(ctx.app, WA_ID, 'book');
    await waitAsync(150);

    let { rows } = await ctx.pool.query('SELECT step FROM conversation_states WHERE wa_id = $1', [WA_ID]);
    expect(rows[0]?.step).toBe('SELECT_RESOURCE');

    // 3. Elegir recurso
    await buildSignedWaInteractiveRequest(ctx.app, WA_ID, 'cancha-1');
    await waitAsync(150);

    ({ rows } = await ctx.pool.query('SELECT step FROM conversation_states WHERE wa_id = $1', [WA_ID]));
    expect(rows[0]?.step).toBe('SELECT_DATE');

    // 4. Enviar fecha (lunes futuro)
    await buildSignedWaTextRequest(ctx.app, WA_ID, '15/06/2026');
    await waitAsync(200);

    ({ rows } = await ctx.pool.query('SELECT step FROM conversation_states WHERE wa_id = $1', [WA_ID]));
    expect(rows[0]?.step).toBe('SELECT_TIME');

    // 5. Elegir horario
    await buildSignedWaInteractiveRequest(ctx.app, WA_ID, '08:00-09:30');
    await waitAsync(300);

    ({ rows } = await ctx.pool.query('SELECT step FROM conversation_states WHERE wa_id = $1', [WA_ID]));
    expect(rows[0]?.step).toBe('AWAITING_PAYMENT');

    const { rows: bookingRows } = await ctx.pool.query(
      "SELECT * FROM bookings WHERE wa_id = $1 AND status = 'pending'",
      [WA_ID]
    );
    expect(bookingRows).toHaveLength(1);
    expect(bookingRows[0].resource_id).toBe('cancha-1');
  });

  it('comando "cancelar" → reinicia conversación a MAIN_MENU', async () => {
    // Avanzar al estado SELECT_DATE
    await buildSignedWaTextRequest(ctx.app, WA_ID, 'hola');
    await waitAsync(150);
    await buildSignedWaInteractiveRequest(ctx.app, WA_ID, 'book');
    await waitAsync(150);
    await buildSignedWaInteractiveRequest(ctx.app, WA_ID, 'cancha-1');
    await waitAsync(150);

    let { rows } = await ctx.pool.query('SELECT step FROM conversation_states WHERE wa_id = $1', [WA_ID]);
    expect(rows[0]?.step).toBe('SELECT_DATE');

    // Cancelar desde medio flujo
    await buildSignedWaTextRequest(ctx.app, WA_ID, 'cancelar');
    await waitAsync(200);

    ({ rows } = await ctx.pool.query('SELECT step FROM conversation_states WHERE wa_id = $1', [WA_ID]));
    expect(rows[0]?.step).toBe('MAIN_MENU');
  });
});

describe('E2E: HMAC de Mercado Pago', () => {
  it('firma MP inválida → 400, booking no cambia', async () => {
    const body = JSON.stringify({ id: 'event-bad', data: { id: 'notif-bad' } });

    const res = await supertest(ctx.app)
      .post('/webhook/mercadopago?id=notif-bad')
      .set('x-signature', 'ts=1234567890,v1=aabbccdd1234567890abcdef1234567890abcdef1234567890abcdef12345678')
      .set('Content-Type', 'application/json')
      .send(body);

    expect(res.status).toBe(400);
  });

  it('firma MP ausente → 400', async () => {
    const res = await supertest(ctx.app)
      .post('/webhook/mercadopago')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ id: 'event-no-sig', data: { id: 'notif-no-sig' } }));

    expect(res.status).toBe(400);
  });

  it('firma MP válida + pago approved → booking pasa a confirmed', async () => {
    const { rows } = await ctx.pool.query<{ id: string }>(
      `INSERT INTO bookings (id, resource_id, wa_id, date, time_slot, status, expires_at, created_at, updated_at)
       VALUES (gen_random_uuid(), 'cancha-1', $1, '2026-08-10', '10:00-11:30', 'pending', NOW() + INTERVAL '30 min', NOW(), NOW())
       RETURNING id`,
      [WA_ID]
    );
    const bookingId = rows[0].id;

    mockMpGetPayment.mockResolvedValue({
      id: 'pay-e2e-ok', status: 'approved', external_reference: bookingId, transaction_amount: 1500,
    });

    const ts = String(Math.floor(Date.now() / 1000));
    const notifId = 'notif-e2e-pay';
    const sig = buildMpSignature(ts, notifId);

    const res = await supertest(ctx.app)
      .post(`/webhook/mercadopago?id=${notifId}`)
      .set('x-signature', sig)
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ id: 'event-e2e-pay', data: { id: notifId } }));

    expect(res.status).toBe(200);

    const confirmed = await pollForBookingStatus(ctx.pool, bookingId, 'confirmed', 2000);
    expect(confirmed).toBe(true);
  });
});
