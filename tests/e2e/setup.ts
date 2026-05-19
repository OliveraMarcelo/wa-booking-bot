import crypto from 'crypto';
import { GenericContainer, type StartedTestContainer } from 'testcontainers';
import { Pool } from 'pg';
import supertest from 'supertest';
import { runMigrations } from '../../src/db/migrate';
import { createApp } from '../../src/app';
import type { BusinessConfig } from '../../src/config/types';
import express from 'express';

export const E2E_CONFIG: BusinessConfig = {
  business: { name: 'Club Pádel', whatsappNumber: '+5491100000000' },
  resources: [{ id: 'cancha-1', name: 'Cancha Norte', type: 'padel' }],
  schedule: {
    monday: { open: '08:00', close: '22:00', slotDurationMinutes: 90 },
    tuesday: { open: '08:00', close: '22:00', slotDurationMinutes: 90 },
    wednesday: { open: '08:00', close: '22:00', slotDurationMinutes: 90 },
    thursday: { open: '08:00', close: '22:00', slotDurationMinutes: 90 },
    friday: { open: '08:00', close: '22:00', slotDurationMinutes: 90 },
    saturday: { open: '09:00', close: '20:00', slotDurationMinutes: 90 },
    sunday: { open: '09:00', close: '18:00', slotDurationMinutes: 90 },
  },
  pricing: { 'cancha-1': 1500 },
  ttlMinutes: 30,
  messages: { welcome: '', menu: '', confirmation: '', expiry: '', reminder: '' },
};

export interface E2EContext {
  pool: Pool;
  app: express.Application;
  container: StartedTestContainer;
}

export async function startE2EInfra(): Promise<E2EContext> {
  const container = await new GenericContainer('postgres:16-alpine')
    .withEnvironment({ POSTGRES_USER: 'test', POSTGRES_PASSWORD: 'test', POSTGRES_DB: 'testdb' })
    .withExposedPorts(5432)
    .start();

  const host = container.getHost();
  const port = container.getMappedPort(5432);
  const url = `postgresql://test:test@${host}:${port}/testdb`;
  process.env.DATABASE_URL = url;
  process.env.MP_ACCESS_TOKEN = 'TEST-token';
  process.env.WA_PHONE_NUMBER_ID = 'test-phone-id';
  process.env.WA_ACCESS_TOKEN = 'test-wa-token';
  process.env.WA_APP_SECRET = WA_APP_SECRET;

  const pool = new Pool({ connectionString: url });
  await runMigrations();

  const { app } = createApp(E2E_CONFIG, pool);

  return { pool, app, container };
}

export async function stopE2EInfra(ctx: E2EContext): Promise<void> {
  await ctx.pool.end();
  await ctx.container.stop();
}

export const WA_APP_SECRET = 'e2e-wa-secret';

function buildRawWaPayload(waId: string, message: unknown) {
  return JSON.stringify({
    entry: [{
      changes: [{
        value: {
          messages: [{
            from: waId,
            id: `msg-${Date.now()}`,
            ...message,
          }],
        },
      }],
    }],
  });
}

function signWaPayload(body: string): string {
  return `sha256=${crypto.createHmac('sha256', WA_APP_SECRET).update(body).digest('hex')}`;
}

export function buildSignedWaTextRequest(app: express.Application, waId: string, text: string) {
  const body = buildRawWaPayload(waId, { type: 'text', text: { body: text } });
  const sig = signWaPayload(body);
  return supertest(app)
    .post('/webhook/whatsapp')
    .set('x-hub-signature-256', sig)
    .set('Content-Type', 'application/json')
    .send(body);
}

export function buildSignedWaInteractiveRequest(app: express.Application, waId: string, replyId: string) {
  const body = buildRawWaPayload(waId, {
    type: 'interactive',
    interactive: { type: 'button_reply', button_reply: { id: replyId, title: replyId } },
  });
  const sig = signWaPayload(body);
  return supertest(app)
    .post('/webhook/whatsapp')
    .set('x-hub-signature-256', sig)
    .set('Content-Type', 'application/json')
    .send(body);
}

export async function pollForBookingStatus(
  pool: Pool,
  bookingId: string,
  expectedStatus: string,
  timeoutMs = 2000
): Promise<boolean> {
  const { getBookingByExternalReference } = await import('../../src/booking/booking.repository');
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const booking = await getBookingByExternalReference(pool, bookingId);
    if (booking?.status === expectedStatus) return true;
    await new Promise((r) => setTimeout(r, 80));
  }
  return false;
}
