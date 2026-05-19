import logger from '../shared/logger';
import { hashWaId } from '../shared/context';
import { getCorrelationId } from '../middleware/correlation-id';
import { loadState, saveState } from './state.repository';
import { ConversationStep, type UserInput, type StepServices } from './types';
import {
  getAvailability,
  createBooking as createBookingService,
  getActiveBookingsForUser,
  cancelBookingByUser,
} from '../booking/booking.service';
import { getConfirmedBookings } from '../booking/booking.repository';
import { generatePaymentLink } from '../payment/payment.service';

interface TransitionResult {
  nextStep: ConversationStep;
  isFallback: boolean;
}

interface ExecuteStepResult {
  context: Record<string, unknown>;
  nextStep: ConversationStep;
}

const GLOBAL_RESET_COMMANDS = ['cancelar', 'reiniciar'];

function isValidDate(text: string): boolean {
  return /^\d{2}\/\d{2}(\/\d{4})?$/.test(text);
}

export function next(currentStep: ConversationStep, input: UserInput): TransitionResult {
  const normalized = (input.text ?? '').trim().toLowerCase();

  if (GLOBAL_RESET_COMMANDS.includes(normalized)) {
    return { nextStep: ConversationStep.WELCOME, isFallback: false };
  }

  const replyId = input.interactiveReplyId ?? '';

  switch (currentStep) {
    case ConversationStep.WELCOME:
      return { nextStep: ConversationStep.MAIN_MENU, isFallback: false };

    case ConversationStep.MAIN_MENU:
      if (replyId === 'book' || normalized.includes('reservar')) {
        return { nextStep: ConversationStep.SELECT_RESOURCE, isFallback: false };
      }
      if (replyId === 'my_bookings') {
        return { nextStep: ConversationStep.MY_BOOKINGS, isFallback: false };
      }
      if (replyId === 'help') {
        return { nextStep: ConversationStep.MAIN_MENU, isFallback: false };
      }
      return { nextStep: ConversationStep.MAIN_MENU, isFallback: true };

    case ConversationStep.SELECT_RESOURCE:
      if (replyId || normalized) {
        return { nextStep: ConversationStep.SELECT_DATE, isFallback: false };
      }
      return { nextStep: ConversationStep.SELECT_RESOURCE, isFallback: true };

    case ConversationStep.SELECT_DATE:
      if (isValidDate(normalized)) {
        return { nextStep: ConversationStep.SELECT_TIME, isFallback: false };
      }
      return { nextStep: ConversationStep.SELECT_DATE, isFallback: true };

    case ConversationStep.SELECT_TIME:
      if (replyId || normalized) {
        return { nextStep: ConversationStep.AWAITING_PAYMENT, isFallback: false };
      }
      return { nextStep: ConversationStep.SELECT_TIME, isFallback: true };

    case ConversationStep.AWAITING_PAYMENT:
      return { nextStep: ConversationStep.AWAITING_PAYMENT, isFallback: true };

    case ConversationStep.MY_BOOKINGS: {
      const idx = parseInt(normalized, 10);
      if (!isNaN(idx) && idx > 0) {
        return { nextStep: ConversationStep.SELECT_BOOKING_ACTION, isFallback: false };
      }
      return { nextStep: ConversationStep.MY_BOOKINGS, isFallback: true };
    }

    case ConversationStep.SELECT_BOOKING_ACTION:
      if (replyId === 'cancel_booking') {
        return { nextStep: ConversationStep.SELECT_BOOKING_ACTION, isFallback: false };
      }
      if (replyId === 'reschedule_booking') {
        return { nextStep: ConversationStep.RESCHEDULING_DATE, isFallback: false };
      }
      if (replyId === 'back_to_menu') {
        return { nextStep: ConversationStep.MAIN_MENU, isFallback: false };
      }
      return { nextStep: ConversationStep.SELECT_BOOKING_ACTION, isFallback: true };

    case ConversationStep.RESCHEDULING_DATE:
      if (isValidDate(normalized)) {
        return { nextStep: ConversationStep.RESCHEDULING_SLOT, isFallback: false };
      }
      return { nextStep: ConversationStep.RESCHEDULING_DATE, isFallback: true };

    case ConversationStep.RESCHEDULING_SLOT:
      if (replyId || normalized) {
        return { nextStep: ConversationStep.AWAITING_PAYMENT, isFallback: false };
      }
      return { nextStep: ConversationStep.RESCHEDULING_SLOT, isFallback: true };

    case ConversationStep.BOOKING_CONFIRMED:
      return { nextStep: ConversationStep.BOOKING_CONFIRMED, isFallback: true };

    case ConversationStep.ERROR:
      return { nextStep: ConversationStep.ERROR, isFallback: true };

    default:
      return { nextStep: ConversationStep.WELCOME, isFallback: false };
  }
}

async function executeStep(
  waId: string,
  currentStep: ConversationStep,
  result: TransitionResult,
  input: UserInput,
  context: Record<string, unknown>,
  services: StepServices
): Promise<ExecuteStepResult> {
  const { nextStep, isFallback } = result;

  if (isFallback) {
    await services.messagingService.sendFallbackMessage(waId, currentStep);
    return { context, nextStep: currentStep };
  }

  const newCtx = { ...context };

  switch (nextStep) {
    case ConversationStep.WELCOME:
    case ConversationStep.MAIN_MENU: {
      const replyId = input.interactiveReplyId ?? '';
      if (replyId === 'help') {
        await services.messagingService.sendTextMessage(
          waId,
          `ℹ️ Para reservar una cancha elegí *Reservar* en el menú.\nPara ver tus turnos confirmados elegí *Ver mis reservas*.\n¿Más consultas? Contactanos por ${services.config.business.whatsappNumber}.`
        );
        return { context: {}, nextStep: ConversationStep.MAIN_MENU };
      }
      await services.messagingService.sendMenu(waId);
      return { context: {}, nextStep: ConversationStep.MAIN_MENU };
    }

    case ConversationStep.SELECT_RESOURCE:
      await services.messagingService.sendResourceList(waId);
      return { context: newCtx, nextStep: ConversationStep.SELECT_RESOURCE };

    case ConversationStep.SELECT_DATE: {
      const resourceId = input.interactiveReplyId ?? input.text ?? '';
      newCtx.resourceId = resourceId;
      await services.messagingService.sendTextMessage(
        waId,
        'Enviame la fecha que querés reservar en formato DD/MM (ej: 15/06).'
      );
      return { context: newCtx, nextStep: ConversationStep.SELECT_DATE };
    }

    case ConversationStep.SELECT_TIME: {
      const dateStr = (input.text ?? '').trim();
      const resourceId = (context.resourceId as string) ?? '';
      const availability = await getAvailability(services.pool, services.config, resourceId, dateStr);

      if ('error' in availability) {
        if (availability.error === 'past_date') {
          await services.messagingService.sendInvalidDateMessage(waId);
        } else {
          await services.messagingService.sendNoAvailabilityMessage(waId, dateStr);
        }
        return { context: newCtx, nextStep: ConversationStep.SELECT_DATE };
      }

      newCtx.date = availability.date;
      await services.messagingService.sendTimeSlotList(waId, availability.slots, availability.date);
      return { context: newCtx, nextStep: ConversationStep.SELECT_TIME };
    }

    case ConversationStep.AWAITING_PAYMENT: {
      const timeSlot = input.interactiveReplyId ?? input.text ?? '';
      const resourceId = (context.resourceId as string) ?? '';
      const date = (context.date as string) ?? '';

      const bookingResult = await createBookingService(
        services.pool,
        services.config,
        waId,
        resourceId,
        date,
        timeSlot
      );

      if ('alreadyPending' in bookingResult) {
        await services.messagingService.sendPendingBookingReminder(waId, bookingResult.alreadyPending);
        newCtx.bookingId = bookingResult.alreadyPending.id;
        return { context: newCtx, nextStep: ConversationStep.AWAITING_PAYMENT };
      }

      if ('conflict' in bookingResult) {
        const refreshed = await getAvailability(services.pool, services.config, resourceId, date);
        if ('slots' in refreshed) {
          await services.messagingService.sendTimeSlotList(waId, refreshed.slots, date);
        } else {
          await services.messagingService.sendSlotUnavailableMessage(waId);
        }
        return { context: newCtx, nextStep: ConversationStep.SELECT_TIME };
      }

      newCtx.bookingId = bookingResult.id;
      const paymentResult = await generatePaymentLink(services.pool, bookingResult.id, services.config);
      if ('initPoint' in paymentResult) {
        await services.messagingService.sendPaymentLink(waId, paymentResult.initPoint);
      } else {
        await services.messagingService.sendPaymentErrorMessage(waId);
      }
      return { context: newCtx, nextStep: ConversationStep.AWAITING_PAYMENT };
    }

    case ConversationStep.MY_BOOKINGS: {
      const bookings = await getConfirmedBookings(services.pool, waId);
      if (bookings.length === 0) {
        await services.messagingService.sendBookingsList(waId, []);
        return { context: {}, nextStep: ConversationStep.MAIN_MENU };
      }
      const idx = parseInt((input.text ?? '').trim(), 10);
      if (!isNaN(idx) && idx >= 1 && idx <= bookings.length) {
        const selected = bookings[idx - 1];
        newCtx.selectedBookingId = selected.id;
        await services.messagingService.sendBookingActionMenu(waId, selected);
        return { context: newCtx, nextStep: ConversationStep.SELECT_BOOKING_ACTION };
      }
      await services.messagingService.sendBookingsList(waId, bookings);
      return { context: newCtx, nextStep: ConversationStep.MY_BOOKINGS };
    }

    case ConversationStep.SELECT_BOOKING_ACTION: {
      const replyId = input.interactiveReplyId ?? '';
      const bookingId = (context.selectedBookingId as string) ?? '';

      if (replyId === 'cancel_booking') {
        const cancelResult = await cancelBookingByUser(services.pool, bookingId, waId);
        if (cancelResult === 'cancelled') {
          const bookings = await getActiveBookingsForUser(services.pool, waId);
          const cancelled = bookings.find((b) => b.id === bookingId) ?? { id: bookingId, resource_id: '', wa_id: waId, date: '', time_slot: '', status: 'cancelled' as const, payment_id: null, preference_id: null, expires_at: new Date(), created_at: new Date(), updated_at: new Date() };
          await services.messagingService.sendBookingCancelledMessage(waId, cancelled);
        } else {
          await services.messagingService.sendCancelForbiddenMessage(waId);
        }
        await services.messagingService.sendMenu(waId);
        return { context: {}, nextStep: ConversationStep.MAIN_MENU };
      }

      if (replyId === 'reschedule_booking') {
        newCtx.originalBookingId = bookingId;
        await services.messagingService.sendReschedulingStartMessage(waId);
        return { context: newCtx, nextStep: ConversationStep.RESCHEDULING_DATE };
      }

      // back_to_menu
      await services.messagingService.sendMenu(waId);
      return { context: {}, nextStep: ConversationStep.MAIN_MENU };
    }

    case ConversationStep.RESCHEDULING_DATE: {
      const dateStr = (input.text ?? '').trim();
      const resourceId = (context.resourceId as string) ?? (services.config.resources[0]?.id ?? '');
      const availability = await getAvailability(services.pool, services.config, resourceId, dateStr);

      if ('error' in availability) {
        if (availability.error === 'past_date') {
          await services.messagingService.sendInvalidDateMessage(waId);
        } else {
          await services.messagingService.sendNoAvailabilityMessage(waId, dateStr);
        }
        return { context: newCtx, nextStep: ConversationStep.RESCHEDULING_DATE };
      }

      newCtx.rescheduleDate = availability.date;
      newCtx.rescheduleResourceId = resourceId;
      await services.messagingService.sendTimeSlotList(waId, availability.slots, availability.date);
      return { context: newCtx, nextStep: ConversationStep.RESCHEDULING_SLOT };
    }

    case ConversationStep.RESCHEDULING_SLOT: {
      const timeSlot = input.interactiveReplyId ?? input.text ?? '';
      const originalBookingId = (context.originalBookingId as string) ?? '';
      const resourceId = (context.rescheduleResourceId as string) ?? (services.config.resources[0]?.id ?? '');
      const date = (context.rescheduleDate as string) ?? '';

      // Crear nueva reserva primero — si falla, no cancelamos la original
      const newBookingResult = await createBookingService(
        services.pool, services.config, waId, resourceId, date, timeSlot
      );

      if ('conflict' in newBookingResult) {
        const refreshed = await getAvailability(services.pool, services.config, resourceId, date);
        if ('slots' in refreshed) {
          await services.messagingService.sendTimeSlotList(waId, refreshed.slots, date);
        } else {
          await services.messagingService.sendSlotUnavailableMessage(waId);
        }
        return { context: newCtx, nextStep: ConversationStep.RESCHEDULING_SLOT };
      }

      if ('alreadyPending' in newBookingResult) {
        await services.messagingService.sendPendingBookingReminder(waId, newBookingResult.alreadyPending);
        return { context: newCtx, nextStep: ConversationStep.AWAITING_PAYMENT };
      }

      // Nueva reserva creada — ahora cancelamos la original
      if (originalBookingId) {
        await cancelBookingByUser(services.pool, originalBookingId, waId);
      }

      newCtx.bookingId = newBookingResult.id;
      const paymentResult = await generatePaymentLink(services.pool, newBookingResult.id, services.config);
      if ('initPoint' in paymentResult) {
        await services.messagingService.sendPaymentLink(waId, paymentResult.initPoint);
      } else {
        await services.messagingService.sendPaymentErrorMessage(waId);
      }
      return { context: newCtx, nextStep: ConversationStep.AWAITING_PAYMENT };
    }

    default:
      return { context: newCtx, nextStep };
  }
}

export async function transition(
  waId: string,
  input: UserInput,
  services: StepServices
): Promise<void> {
  const state = await loadState(services.pool, waId);
  const previousStep = state.step;

  const result = next(state.step, input);
  const { isFallback } = result;

  const execResult = await executeStep(waId, previousStep, result, input, state.context, services);

  if (!isFallback) {
    await saveState(services.pool, waId, execResult.nextStep, execResult.context);
    logger.info({
      event: 'conversation.state_changed',
      previousStep,
      nextStep: execResult.nextStep,
      waId: hashWaId(waId),
      correlationId: getCorrelationId(),
    });
  }
}
