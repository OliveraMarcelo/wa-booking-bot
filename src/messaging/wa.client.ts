import axios from 'axios';
import logger from '../shared/logger';
import { getCorrelationId } from '../middleware/correlation-id';
import { hashWaId } from '../shared/context';
import type { WaMessagePayload } from './templates';

export interface WaClientConfig {
  phoneNumberId: string;
  accessToken: string;
  timeoutMs?: number;
}

const RETRY_DELAYS = [1000, 2000, 4000];

export function createWaClient(config: WaClientConfig) {
  const http = axios.create({
    baseURL: 'https://graph.facebook.com/v17.0',
    headers: { Authorization: `Bearer ${config.accessToken}` },
    timeout: config.timeoutMs ?? 10000,
  });

  const url = `/${config.phoneNumberId}/messages`;

  async function sendMessage(waId: string, payload: WaMessagePayload): Promise<void> {
    for (let attempt = 0; attempt <= RETRY_DELAYS.length; attempt++) {
      try {
        await http.post(url, payload);
        return;
      } catch (err) {
        const isRateLimit = axios.isAxiosError(err) && err.response?.status === 429;
        const canRetry = isRateLimit && attempt < RETRY_DELAYS.length;

        if (canRetry) {
          await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS[attempt]));
          continue;
        }

        logger.error({
          event: 'messaging.send_failed',
          correlationId: getCorrelationId(),
          waId: hashWaId(waId),
          error: { message: (err as Error).message },
        });
        return;
      }
    }
  }

  return { sendMessage };
}

export type WaClient = ReturnType<typeof createWaClient>;
