import type { Request, Response } from 'express';
import logger from '../../shared/logger';
import { getCorrelationId } from '../../middleware/correlation-id';
import { transition } from '../../conversation/state-machine';
import type { StepServices, UserInput } from '../../conversation/types';
import type { WaWebhookPayload, WaInteractiveMessage } from './types';

let _services: StepServices | null = null;

export function initWebhookServices(services: StepServices): void {
  _services = services;
}

export async function processWhatsappEvent(payload: WaWebhookPayload): Promise<void> {
  const messages = payload?.entry?.[0]?.changes?.[0]?.value?.messages;
  if (!messages || messages.length === 0) return;

  const message = messages[0];
  const waId = message.from;

  let input: UserInput;
  if (message.type === 'text') {
    input = { type: 'text', text: message.text.body };
  } else if (message.type === 'interactive') {
    const interactive = (message as WaInteractiveMessage).interactive;
    const replyId = interactive.button_reply?.id ?? interactive.list_reply?.id ?? '';
    input = { type: 'interactive_reply', interactiveReplyId: replyId };
  } else {
    return;
  }

  if (!_services) {
    logger.error({ event: 'webhook.services_not_initialized', correlationId: getCorrelationId() });
    return;
  }

  await transition(waId, input, _services);
}

export function verifyWebhook(req: Request, res: Response): void {
  const mode = req.query['hub.mode'] as string;
  const token = req.query['hub.verify_token'] as string;
  const challenge = req.query['hub.challenge'] as string;

  if (mode === 'subscribe' && token === process.env.WA_VERIFY_TOKEN) {
    res.send(challenge);
  } else {
    res.sendStatus(403);
  }
}

export async function whatsappWebhookHandler(req: Request, res: Response): Promise<void> {
  res.sendStatus(200);
  try {
    await processWhatsappEvent(req.body as WaWebhookPayload);
  } catch (error) {
    logger.error({
      event: 'webhook.processing_error',
      correlationId: getCorrelationId(),
      error: { message: (error as Error).message, stack: (error as Error).stack },
    });
  }
}
