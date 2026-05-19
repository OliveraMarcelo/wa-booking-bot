import axios from 'axios';
import logger from '../shared/logger';
import { getCorrelationId } from '../middleware/correlation-id';

export interface MpPreferenceInput {
  bookingId: string;
  title: string;
  unitPrice: number;
  expirationDate: string;
}

export interface MpPreferenceResponse {
  id: string;
  init_point: string;
  sandbox_init_point: string;
}

export interface MpPaymentDetails {
  id: number;
  status: string;
  external_reference: string;
  transaction_amount: number;
}

export class MpApiError extends Error {
  constructor(
    public readonly status: number,
    message: string
  ) {
    super(message);
    this.name = 'MpApiError';
  }
}

export function createMpClient(accessToken: string, timeoutMs = 10000) {
  const http = axios.create({
    baseURL: 'https://api.mercadopago.com',
    timeout: timeoutMs,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
  });

  async function createPreference(data: MpPreferenceInput): Promise<MpPreferenceResponse> {
    try {
      const body = {
        items: [{ title: data.title, quantity: 1, unit_price: data.unitPrice }],
        expiration_date_to: data.expirationDate,
        external_reference: data.bookingId,
      };
      const response = await http.post<MpPreferenceResponse>('/checkout/preferences', body);
      return response.data;
    } catch (err) {
      const isTimeout = axios.isAxiosError(err) && err.code === 'ECONNABORTED';
      const status = axios.isAxiosError(err) ? (err.response?.status ?? 0) : 0;
      const message = (err as Error).message;
      logger.error({
        event: 'payment.preference_error',
        correlationId: getCorrelationId(),
        status,
        isTimeout,
        error: message,
      });
      throw new MpApiError(status, message);
    }
  }

  async function getPayment(paymentId: string | number): Promise<MpPaymentDetails> {
    try {
      const response = await http.get<MpPaymentDetails>(`/v1/payments/${paymentId}`);
      return response.data;
    } catch (err) {
      const status = axios.isAxiosError(err) ? (err.response?.status ?? 0) : 0;
      const message = (err as Error).message;
      logger.error({
        event: 'payment.get_details_failed',
        correlationId: getCorrelationId(),
        paymentId: String(paymentId),
        status,
        error: message,
      });
      throw new MpApiError(status, message);
    }
  }

  return { createPreference, getPayment };
}

export type MpClient = ReturnType<typeof createMpClient>;
