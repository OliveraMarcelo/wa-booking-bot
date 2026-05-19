import type { Pool } from 'pg';
import logger from '../shared/logger';
import { hashWaId } from '../shared/context';
import { getCorrelationId } from '../middleware/correlation-id';
import { createMpClient, MpApiError } from './mp.client';
import { isEventProcessed, markEventProcessed } from './idempotency.repository';
import {
  getBookingByExternalReference,
  updateBookingPreferenceId,
  confirmBooking,
} from '../booking/booking.repository';
import type { BusinessConfig } from '../config/types';
import type { MessagingService } from '../conversation/types';

function formatDate(dateStr: string): string {
  return new Date(dateStr + 'T00:00:00Z').toLocaleDateString('es-AR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export async function generatePaymentLink(
  pool: Pool,
  bookingId: string,
  config: BusinessConfig
): Promise<{ initPoint: string } | { error: 'mp_api_error' }> {
  const booking = await getBookingByExternalReference(pool, bookingId);
  if (!booking) {
    logger.error({ event: 'payment.booking_not_found', correlationId: getCorrelationId(), bookingId });
    return { error: 'mp_api_error' };
  }

  const resource = config.resources.find((r) => r.id === booking.resource_id);
  const resourceName = resource?.name ?? booking.resource_id;
  const unitPrice = config.pricing[booking.resource_id] ?? 0;
  const title = `${resourceName} - ${formatDate(booking.date)}`;
  const expirationDate = new Date(booking.expires_at).toISOString();

  const mpClient = createMpClient(process.env.MP_ACCESS_TOKEN!);
  try {
    const preference = await mpClient.createPreference({ bookingId, title, unitPrice, expirationDate });
    await updateBookingPreferenceId(pool, bookingId, preference.id);
    logger.info({
      event: 'payment.preference_created',
      correlationId: getCorrelationId(),
      bookingId,
      preferenceId: preference.id,
    });
    return { initPoint: preference.init_point };
  } catch (err) {
    if (err instanceof MpApiError) {
      logger.error({
        event: 'payment.preference_error',
        correlationId: getCorrelationId(),
        bookingId,
        status: err.status,
        error: err.message,
      });
      return { error: 'mp_api_error' };
    }
    throw err;
  }
}

export async function processPaymentWebhook(
  pool: Pool,
  config: BusinessConfig,
  messagingService: MessagingService,
  payload: unknown,
  correlationId: string
): Promise<void> {
  const data = payload as Record<string, unknown>;
  const eventId = String(data.id ?? '');
  const paymentData = (data.data as Record<string, unknown>) ?? {};
  const paymentId = String(paymentData.id ?? '');

  if (!eventId || !paymentId) {
    logger.warn({ event: 'webhook.invalid_payload', source: 'mercadopago', correlationId });
    return;
  }

  if (await isEventProcessed(pool, eventId, 'mercadopago')) {
    logger.info({ event: 'payment.duplicate_ignored', correlationId, eventId });
    return;
  }

  await markEventProcessed(pool, eventId, 'mercadopago');
  logger.info({ event: 'webhook.received', source: 'mercadopago', correlationId, eventId });

  const mpClient = createMpClient(process.env.MP_ACCESS_TOKEN!);
  let paymentDetails: { status: string; external_reference: string };
  try {
    paymentDetails = await mpClient.getPayment(paymentId);
  } catch {
    logger.error({ event: 'payment.get_details_failed', correlationId, paymentId });
    return;
  }

  if (paymentDetails.status !== 'approved') {
    logger.info({ event: 'payment.not_approved', correlationId, paymentId, status: paymentDetails.status });
    return;
  }

  const bookingId = paymentDetails.external_reference;
  const booking = await getBookingByExternalReference(pool, bookingId);

  if (!booking) {
    logger.error({ event: 'payment.booking_not_found', correlationId, bookingId, paymentId });
    return;
  }

  if (booking.status === 'expired' || booking.status === 'cancelled') {
    logger.warn({
      event: 'payment.late_payment_detected',
      correlationId,
      bookingId,
      paymentId,
      bookingStatus: booking.status,
    });
    await messagingService.sendLatePaymentMessage(booking.wa_id);
    return;
  }

  const confirmed = await confirmBooking(pool, bookingId, paymentId);
  if (!confirmed) {
    logger.warn({ event: 'payment.confirm_race_condition', correlationId, bookingId, paymentId });
    return;
  }

  logger.info({
    event: 'booking.confirmed',
    correlationId,
    bookingId,
    paymentId,
    waId: hashWaId(confirmed.wa_id),
  });

  await messagingService.sendConfirmation(confirmed.wa_id, confirmed);
}
