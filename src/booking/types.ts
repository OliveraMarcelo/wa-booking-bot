export type BookingStatus = 'pending' | 'confirmed' | 'expired' | 'cancelled';

export interface Booking {
  id: string;
  resource_id: string;
  wa_id: string;
  date: string;
  time_slot: string;
  status: BookingStatus;
  payment_id: string | null;
  preference_id: string | null;
  expires_at: Date;
  created_at: Date;
  updated_at: Date;
}

export interface CreateBookingInput {
  resourceId: string;
  waId: string;
  date: string;
  timeSlot: string;
  expiresAt: Date;
}

export interface AvailabilitySlot {
  timeSlot: string;
  available: boolean;
}

export interface TimeSlot {
  id: string;
  label: string;
}

export class ConflictError extends Error {
  constructor() {
    super('Slot already booked');
    this.name = 'ConflictError';
  }
}

export class BookingNotFoundError extends Error {
  constructor() {
    super('Booking not found');
    this.name = 'BookingNotFoundError';
  }
}

export class BookingAlreadyInactiveError extends Error {
  constructor() {
    super('Booking is already cancelled or expired');
    this.name = 'BookingAlreadyInactiveError';
  }
}

export interface BookingFilters {
  status?: BookingStatus;
  date?: string;
  resourceId?: string;
}

export interface Pagination {
  page: number;
  pageSize: number;
}
