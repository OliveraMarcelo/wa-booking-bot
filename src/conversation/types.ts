import type { Pool } from 'pg';
import type { BusinessConfig } from '../config/types';
import type { Booking, TimeSlot } from '../booking/types';

export enum ConversationStep {
  WELCOME = 'WELCOME',
  MAIN_MENU = 'MAIN_MENU',
  SELECT_RESOURCE = 'SELECT_RESOURCE',
  SELECT_DATE = 'SELECT_DATE',
  SELECT_TIME = 'SELECT_TIME',
  AWAITING_PAYMENT = 'AWAITING_PAYMENT',
  BOOKING_CONFIRMED = 'BOOKING_CONFIRMED',
  MY_BOOKINGS = 'MY_BOOKINGS',
  SELECT_BOOKING_ACTION = 'SELECT_BOOKING_ACTION',
  RESCHEDULING_DATE = 'RESCHEDULING_DATE',
  RESCHEDULING_SLOT = 'RESCHEDULING_SLOT',
  ERROR = 'ERROR',
}

export interface ConversationState {
  waId: string;
  step: ConversationStep;
  context: Record<string, unknown>;
  updatedAt: Date;
}

export interface UserInput {
  type: 'text' | 'interactive_reply';
  text?: string;
  interactiveReplyId?: string;
}

export interface MessagingService {
  sendMenu(waId: string): Promise<void>;
  sendResourceList(waId: string): Promise<void>;
  sendTimeSlotList(waId: string, slots: TimeSlot[], date: string): Promise<void>;
  sendFallbackMessage(waId: string, step: ConversationStep): Promise<void>;
  sendTextMessage(waId: string, text: string): Promise<void>;
  sendInvalidDateMessage(waId: string): Promise<void>;
  sendNoAvailabilityMessage(waId: string, date: string): Promise<void>;
  sendPendingBookingReminder(waId: string, booking: Booking): Promise<void>;
  sendSlotUnavailableMessage(waId: string): Promise<void>;
  sendBookingsList(waId: string, bookings: Booking[]): Promise<void>;
  sendPaymentLink(waId: string, initPoint: string): Promise<void>;
  sendPaymentErrorMessage(waId: string): Promise<void>;
  sendConfirmation(waId: string, booking: Booking): Promise<void>;
  sendExpiryNotification(waId: string, booking: Booking): Promise<void>;
  sendReminder(waId: string, booking: Booking): Promise<void>;
  sendLatePaymentMessage(waId: string): Promise<void>;
  sendBookingCancelledMessage(waId: string, booking: Booking): Promise<void>;
  sendCancelForbiddenMessage(waId: string): Promise<void>;
  sendBookingActionMenu(waId: string, booking: Booking): Promise<void>;
  sendReschedulingStartMessage(waId: string): Promise<void>;
}

export interface StepServices {
  messagingService: MessagingService;
  pool: Pool;
  config: BusinessConfig;
}
