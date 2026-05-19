import express from 'express';
import type { Pool } from 'pg';
import { correlationIdMiddleware } from './middleware/correlation-id';
import { healthRouter } from './health/router';
import { errorHandler } from './middleware/error-handler';
import { whatsappRouter } from './webhooks/whatsapp/router';
import { initWebhookServices } from './webhooks/whatsapp/handler';
import { mpRouter } from './webhooks/mercadopago/router';
import { initMpWebhookServices } from './webhooks/mercadopago/handler';
import { createWaClient } from './messaging/wa.client';
import { createMessagingService } from './messaging/messaging.service';
import { pool as defaultPool } from './db/pool';
import { authRouter } from './admin/auth/router';
import { jwtMiddleware } from './admin/auth/jwt.middleware';
import { createAdminBookingsRouter } from './admin/bookings/router';
import type { BusinessConfig } from './config/types';

export interface AppResult {
  app: express.Application;
  messagingService: ReturnType<typeof createMessagingService>;
}

export function createApp(config: BusinessConfig, poolOverride?: Pool): AppResult {
  const pool = poolOverride ?? defaultPool;
  const waClient = createWaClient({
    phoneNumberId: process.env.WA_PHONE_NUMBER_ID!,
    accessToken: process.env.WA_ACCESS_TOKEN!,
  });
  const messagingService = createMessagingService(waClient, config);
  const services = { messagingService, pool, config };

  initWebhookServices(services);
  initMpWebhookServices(services);

  const app = express();
  app.use(correlationIdMiddleware);
  app.use('/health', healthRouter);
  app.use('/webhook/whatsapp', whatsappRouter);
  app.use('/webhook/mercadopago', mpRouter);
  app.use('/api/v1/auth', express.json(), authRouter);
  app.use('/api/v1/admin/bookings', express.json(), jwtMiddleware, createAdminBookingsRouter(pool));
  app.use(errorHandler);
  return { app, messagingService };
}
