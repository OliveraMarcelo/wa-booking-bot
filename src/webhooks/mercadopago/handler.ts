import type { Request, Response } from 'express';
import logger from '../../shared/logger';
import { getCorrelationId } from '../../middleware/correlation-id';
import { processPaymentWebhook } from '../../payment/payment.service';
import type { StepServices } from '../../conversation/types';

let _services: StepServices | null = null;

export function initMpWebhookServices(services: StepServices): void {
  _services = services;
}

async function processMpEvent(payload: unknown): Promise<void> {
  if (!_services) {
    logger.error({ event: 'webhook.services_not_initialized', source: 'mercadopago', correlationId: getCorrelationId() });
    return;
  }
  await processPaymentWebhook(
    _services.pool,
    _services.config,
    _services.messagingService,
    payload,
    getCorrelationId() ?? ''
  );
}

export async function mpWebhookHandler(req: Request, res: Response): Promise<void> {
  res.sendStatus(200);
  try {
    await processMpEvent(req.body);
  } catch (error) {
    logger.error({
      event: 'webhook.processing_error',
      source: 'mercadopago',
      correlationId: getCorrelationId(),
      error: { message: (error as Error).message, stack: (error as Error).stack },
    });
  }
}
