import type { Pool } from 'pg';
import logger from '../shared/logger';
import { hashWaId } from '../shared/context';
import { getCorrelationId } from '../middleware/correlation-id';
import {
  getAvailableSlots,
  createBooking as repoCreateBooking,
  getUserActivePendingBooking,
  getConfirmedBookings,
  anonymizeBookings,
  findBookingById,
  cancelBooking as repoCancelBooking,
} from './booking.repository';
import { deleteConversationState } from '../conversation/state.repository';
import { ConflictError, type Booking, type TimeSlot } from './types';
import type { BusinessConfig, DaySchedule } from '../config/types';

const DAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

function parseDateStr(dateStr: string): Date | null {
  const trimmed = dateStr.trim();
  let day: number, month: number, year: number;

  if (/^\d{2}\/\d{2}\/\d{4}$/.test(trimmed)) {
    [day, month, year] = trimmed.split('/').map(Number);
  } else if (/^\d{2}\/\d{2}$/.test(trimmed)) {
    [day, month] = trimmed.split('/').map(Number);
    year = new Date().getFullYear();
  } else {
    return null;
  }

  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1) return null; // invalid date (e.g. 31/04)
  return date;
}

function toISO(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function generateSlots(schedule: DaySchedule): string[] {
  const [openH, openM] = schedule.open.split(':').map(Number);
  const [closeH, closeM] = schedule.close.split(':').map(Number);
  const closeMin = closeH * 60 + closeM;
  const slots: string[] = [];

  let cur = openH * 60 + openM;
  while (cur + schedule.slotDurationMinutes <= closeMin) {
    const sh = String(Math.floor(cur / 60)).padStart(2, '0');
    const sm = String(cur % 60).padStart(2, '0');
    const end = cur + schedule.slotDurationMinutes;
    const eh = String(Math.floor(end / 60)).padStart(2, '0');
    const em = String(end % 60).padStart(2, '0');
    slots.push(`${sh}:${sm}-${eh}:${em}`);
    cur += schedule.slotDurationMinutes;
  }
  return slots;
}

export async function getAvailability(
  pool: Pool,
  config: BusinessConfig,
  resourceId: string,
  dateStr: string
): Promise<{ slots: TimeSlot[]; date: string } | { error: 'past_date' | 'no_slots' }> {
  const date = parseDateStr(dateStr);
  if (!date) return { error: 'past_date' };

  const todayUTC = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate()));
  if (date < todayUTC) return { error: 'past_date' };

  const dayName = DAY_NAMES[date.getUTCDay()];
  const schedule = config.schedule[dayName];
  if (!schedule) return { error: 'no_slots' };

  const allSlots = generateSlots(schedule);
  const dateISO = toISO(date);
  const availableRaw = await getAvailableSlots(pool, resourceId, dateISO, allSlots);

  logger.info({
    event: 'availability.queried',
    correlationId: getCorrelationId(),
    resourceId,
    date: dateISO,
    availableCount: availableRaw.length,
  });

  if (availableRaw.length === 0) return { error: 'no_slots' };

  const slots: TimeSlot[] = availableRaw.map((s) => ({ id: s, label: s }));
  return { slots, date: dateISO };
}

export async function createBooking(
  pool: Pool,
  config: BusinessConfig,
  waId: string,
  resourceId: string,
  date: string,
  timeSlot: string
): Promise<Booking | { conflict: true } | { alreadyPending: Booking }> {
  const existing = await getUserActivePendingBooking(pool, waId);
  if (existing) return { alreadyPending: existing };

  const expiresAt = new Date(Date.now() + config.ttlMinutes * 60 * 1000);
  try {
    const booking = await repoCreateBooking(pool, { resourceId, waId, date, timeSlot, expiresAt });
    logger.info({
      event: 'booking.created',
      correlationId: getCorrelationId(),
      bookingId: booking.id,
      resourceId,
      date,
      timeSlot,
      waId: hashWaId(waId),
    });
    return booking;
  } catch (err) {
    if (err instanceof ConflictError) {
      logger.warn({
        event: 'booking.conflict',
        correlationId: getCorrelationId(),
        resourceId,
        date,
        timeSlot,
        waId: hashWaId(waId),
      });
      return { conflict: true };
    }
    throw err;
  }
}

export async function getActiveBookingsForUser(pool: Pool, waId: string): Promise<Booking[]> {
  const bookings = await getConfirmedBookings(pool, waId);
  logger.info({
    event: 'bookings.listed',
    correlationId: getCorrelationId(),
    waId: hashWaId(waId),
    count: bookings.length,
  });
  return bookings;
}

export async function cancelBookingByUser(
  pool: Pool,
  bookingId: string,
  waId: string
): Promise<'cancelled' | 'not-found' | 'forbidden' | 'already-inactive'> {
  const booking = await findBookingById(pool, bookingId);
  if (!booking) return 'not-found';
  if (booking.wa_id !== waId) return 'forbidden';
  if (booking.status === 'cancelled' || booking.status === 'expired') return 'already-inactive';

  const cancelled = await repoCancelBooking(pool, bookingId);
  if (!cancelled) return 'already-inactive';

  logger.info({
    event: 'booking.cancelled_by_user',
    bookingId,
    waId: hashWaId(waId),
    correlationId: getCorrelationId(),
  });
  return 'cancelled';
}

export async function anonymizeUserData(pool: Pool, waId: string): Promise<void> {
  const [bookingsCount] = await Promise.all([
    anonymizeBookings(pool, waId),
    deleteConversationState(pool, waId),
  ]);
  logger.info({
    event: 'user.anonymized',
    waId: hashWaId(waId),
    bookingsAnonymized: bookingsCount,
  });
}
