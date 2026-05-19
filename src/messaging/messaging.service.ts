import logger from '../shared/logger';
import { getCorrelationId } from '../middleware/correlation-id';
import { hashWaId } from '../shared/context';
import {
  buildWelcomeMenu,
  buildResourceList,
  buildTimeSlotList,
  buildFallbackMessage,
  buildTextMessage,
  buildInvalidDateMessage,
  buildNoAvailabilityMessage,
  buildSlotUnavailableMessage,
  buildPendingBookingReminderMessage,
  buildBookingsListMessage,
  buildNoBookingsMessage,
  buildPaymentLinkMessage,
  buildPaymentErrorMessage,
  buildConfirmationMessage,
  buildExpiryMessage,
  buildReminderMessage,
  buildLatePaymentMessage,
  buildBookingCancelledMessage,
  buildCancelForbiddenMessage,
  buildBookingActionMenu,
  buildReschedulingStartMessage,
} from './templates';
import type { WaClient } from './wa.client';
import type { ConversationStep, MessagingService } from '../conversation/types';
import type { BusinessConfig } from '../config/types';
import type { Resource } from '../config/types';
import type { Booking, TimeSlot } from '../booking/types';

export function createMessagingService(waClient: WaClient, config: BusinessConfig): MessagingService {
  async function sendMenu(waId: string): Promise<void> {
    await waClient.sendMessage(waId, buildWelcomeMenu(waId, config.business.name));
    logger.info({ event: 'messaging.menu_sent', correlationId: getCorrelationId(), waId: hashWaId(waId) });
  }

  async function sendResourceList(waId: string): Promise<void> {
    await waClient.sendMessage(waId, buildResourceList(waId, config.resources as Resource[]));
    logger.info({ event: 'messaging.resource_list_sent', correlationId: getCorrelationId(), waId: hashWaId(waId) });
  }

  async function sendTimeSlotList(waId: string, slots: TimeSlot[], date: string): Promise<void> {
    await waClient.sendMessage(waId, buildTimeSlotList(waId, slots, date));
    logger.info({ event: 'messaging.timeslot_list_sent', correlationId: getCorrelationId(), waId: hashWaId(waId) });
  }

  async function sendTextMessage(waId: string, text: string): Promise<void> {
    await waClient.sendMessage(waId, buildTextMessage(waId, text));
    logger.info({ event: 'messaging.text_sent', correlationId: getCorrelationId(), waId: hashWaId(waId) });
  }

  async function sendFallbackMessage(waId: string, step: ConversationStep): Promise<void> {
    await waClient.sendMessage(waId, buildFallbackMessage(waId, step));
    logger.info({ event: 'messaging.fallback_sent', correlationId: getCorrelationId(), waId: hashWaId(waId), step });
  }

  async function sendInvalidDateMessage(waId: string): Promise<void> {
    await waClient.sendMessage(waId, buildInvalidDateMessage(waId));
    logger.info({ event: 'messaging.invalid_date_sent', correlationId: getCorrelationId(), waId: hashWaId(waId) });
  }

  async function sendNoAvailabilityMessage(waId: string, date: string): Promise<void> {
    await waClient.sendMessage(waId, buildNoAvailabilityMessage(waId, date));
    logger.info({ event: 'messaging.no_availability_sent', correlationId: getCorrelationId(), waId: hashWaId(waId), date });
  }

  async function sendPendingBookingReminder(waId: string, booking: Booking): Promise<void> {
    await waClient.sendMessage(waId, buildPendingBookingReminderMessage(waId, booking));
    logger.info({ event: 'messaging.pending_reminder_sent', correlationId: getCorrelationId(), waId: hashWaId(waId) });
  }

  async function sendSlotUnavailableMessage(waId: string): Promise<void> {
    await waClient.sendMessage(waId, buildSlotUnavailableMessage(waId));
    logger.info({ event: 'messaging.slot_unavailable_sent', correlationId: getCorrelationId(), waId: hashWaId(waId) });
  }

  async function sendBookingsList(waId: string, bookings: Booking[]): Promise<void> {
    const payload =
      bookings.length === 0 ? buildNoBookingsMessage(waId) : buildBookingsListMessage(waId, bookings, config);
    await waClient.sendMessage(waId, payload);
    logger.info({
      event: 'messaging.bookings_list_sent',
      correlationId: getCorrelationId(),
      waId: hashWaId(waId),
      count: bookings.length,
    });
  }

  async function sendPaymentLink(waId: string, initPoint: string): Promise<void> {
    await waClient.sendMessage(waId, buildPaymentLinkMessage(waId, initPoint));
    logger.info({ event: 'messaging.payment_link_sent', correlationId: getCorrelationId(), waId: hashWaId(waId) });
  }

  async function sendPaymentErrorMessage(waId: string): Promise<void> {
    await waClient.sendMessage(waId, buildPaymentErrorMessage(waId));
    logger.info({ event: 'messaging.payment_error_sent', correlationId: getCorrelationId(), waId: hashWaId(waId) });
  }

  async function sendConfirmation(waId: string, booking: Booking): Promise<void> {
    await waClient.sendMessage(waId, buildConfirmationMessage(waId, booking, config));
    logger.info({
      event: 'messaging.confirmation_sent',
      correlationId: getCorrelationId(),
      waId: hashWaId(waId),
      bookingId: booking.id,
    });
  }

  async function sendExpiryNotification(waId: string, booking: Booking): Promise<void> {
    await waClient.sendMessage(waId, buildExpiryMessage(waId, booking, config));
    logger.info({
      event: 'messaging.expiry_sent',
      correlationId: getCorrelationId(),
      waId: hashWaId(waId),
      bookingId: booking.id,
    });
  }

  async function sendReminder(waId: string, booking: Booking): Promise<void> {
    await waClient.sendMessage(waId, buildReminderMessage(waId, booking, config));
    logger.info({
      event: 'messaging.reminder_sent',
      correlationId: getCorrelationId(),
      waId: hashWaId(waId),
      bookingId: booking.id,
    });
  }

  async function sendLatePaymentMessage(waId: string): Promise<void> {
    await waClient.sendMessage(waId, buildLatePaymentMessage(waId));
    logger.info({ event: 'messaging.late_payment_sent', correlationId: getCorrelationId(), waId: hashWaId(waId) });
  }

  async function sendBookingCancelledMessage(waId: string, booking: Booking): Promise<void> {
    await waClient.sendMessage(waId, buildBookingCancelledMessage(waId, booking, config));
    logger.info({ event: 'messaging.booking_cancelled_sent', correlationId: getCorrelationId(), waId: hashWaId(waId) });
  }

  async function sendCancelForbiddenMessage(waId: string): Promise<void> {
    await waClient.sendMessage(waId, buildCancelForbiddenMessage(waId));
    logger.info({ event: 'messaging.cancel_forbidden_sent', correlationId: getCorrelationId(), waId: hashWaId(waId) });
  }

  async function sendBookingActionMenu(waId: string, booking: Booking): Promise<void> {
    await waClient.sendMessage(waId, buildBookingActionMenu(waId, booking, config));
    logger.info({ event: 'messaging.booking_action_menu_sent', correlationId: getCorrelationId(), waId: hashWaId(waId) });
  }

  async function sendReschedulingStartMessage(waId: string): Promise<void> {
    await waClient.sendMessage(waId, buildReschedulingStartMessage(waId));
    logger.info({ event: 'messaging.rescheduling_start_sent', correlationId: getCorrelationId(), waId: hashWaId(waId) });
  }

  return {
    sendMenu,
    sendResourceList,
    sendTimeSlotList,
    sendTextMessage,
    sendFallbackMessage,
    sendInvalidDateMessage,
    sendNoAvailabilityMessage,
    sendPendingBookingReminder,
    sendSlotUnavailableMessage,
    sendBookingsList,
    sendPaymentLink,
    sendPaymentErrorMessage,
    sendConfirmation,
    sendExpiryNotification,
    sendReminder,
    sendLatePaymentMessage,
    sendBookingCancelledMessage,
    sendCancelForbiddenMessage,
    sendBookingActionMenu,
    sendReschedulingStartMessage,
  };
}
