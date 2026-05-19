import { types } from 'pg';
import type { Pool } from 'pg';
import { ConflictError, type Booking, type CreateBookingInput, type BookingFilters, type Pagination } from './types';

// Retornar la columna DATE como string ISO en lugar de objeto Date
types.setTypeParser(1082, (val: string) => val);

export async function getOccupiedSlots(pool: Pool, resourceId: string, date: string): Promise<string[]> {
  const { rows } = await pool.query<{ time_slot: string }>(
    `SELECT time_slot FROM bookings
     WHERE resource_id = $1 AND date = $2 AND status IN ('confirmed', 'pending')`,
    [resourceId, date]
  );
  return rows.map((r) => r.time_slot);
}

export async function getAvailableSlots(
  pool: Pool,
  resourceId: string,
  date: string,
  allSlots: string[]
): Promise<string[]> {
  const occupied = await getOccupiedSlots(pool, resourceId, date);
  return allSlots.filter((s) => !occupied.includes(s));
}

export async function createBooking(pool: Pool, data: CreateBookingInput): Promise<Booking> {
  try {
    const { rows } = await pool.query<Booking>(
      `INSERT INTO bookings
         (id, resource_id, wa_id, date, time_slot, status, expires_at, created_at, updated_at)
       VALUES
         (gen_random_uuid(), $1, $2, $3, $4, 'pending', $5, NOW(), NOW())
       RETURNING *`,
      [data.resourceId, data.waId, data.date, data.timeSlot, data.expiresAt]
    );
    return rows[0];
  } catch (err: unknown) {
    if ((err as { code?: string }).code === '23505') {
      throw new ConflictError();
    }
    throw err;
  }
}

export async function getUserActivePendingBooking(pool: Pool, waId: string): Promise<Booking | null> {
  const { rows } = await pool.query<Booking>(
    `SELECT * FROM bookings
     WHERE wa_id = $1 AND status = 'pending' AND expires_at > NOW()
     LIMIT 1`,
    [waId]
  );
  return rows[0] ?? null;
}

export async function getConfirmedBookings(pool: Pool, waId: string): Promise<Booking[]> {
  const { rows } = await pool.query<Booking>(
    `SELECT * FROM bookings
     WHERE wa_id = $1 AND status = 'confirmed' AND date >= CURRENT_DATE
     ORDER BY date ASC, time_slot ASC
     LIMIT 5`,
    [waId]
  );
  return rows;
}

export async function getBookingByExternalReference(pool: Pool, bookingId: string): Promise<Booking | null> {
  const { rows } = await pool.query<Booking>('SELECT * FROM bookings WHERE id = $1 LIMIT 1', [bookingId]);
  return rows[0] ?? null;
}

export async function updateBookingPreferenceId(pool: Pool, bookingId: string, preferenceId: string): Promise<void> {
  await pool.query('UPDATE bookings SET preference_id = $1, updated_at = NOW() WHERE id = $2', [
    preferenceId,
    bookingId,
  ]);
}

export async function confirmBooking(pool: Pool, bookingId: string, paymentId: string): Promise<Booking | null> {
  const { rows } = await pool.query<Booking>(
    `UPDATE bookings
     SET status = 'confirmed', payment_id = $2, updated_at = NOW()
     WHERE id = $1 AND status = 'pending'
     RETURNING *`,
    [bookingId, paymentId]
  );
  return rows[0] ?? null;
}

export async function findAllBookings(
  pool: Pool,
  filters: BookingFilters,
  pagination: Pagination
): Promise<{ bookings: Booking[]; total: number }> {
  const conditions: string[] = [];
  const params: unknown[] = [];
  let idx = 1;

  if (filters.status) {
    conditions.push(`status = $${idx++}`);
    params.push(filters.status);
  }
  if (filters.date) {
    conditions.push(`date = $${idx++}::date`);
    params.push(filters.date);
  }
  if (filters.resourceId) {
    conditions.push(`resource_id = $${idx++}`);
    params.push(filters.resourceId);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const offset = (pagination.page - 1) * pagination.pageSize;

  const { rows } = await pool.query<Booking & { total_count: string }>(
    `SELECT *, COUNT(*) OVER() AS total_count
     FROM bookings ${where}
     ORDER BY created_at DESC
     LIMIT $${idx++} OFFSET $${idx}`,
    [...params, pagination.pageSize, offset]
  );

  const total = rows.length > 0 ? parseInt(rows[0].total_count, 10) : 0;
  return { bookings: rows, total };
}

export async function findBookingById(pool: Pool, bookingId: string): Promise<Booking | null> {
  const { rows } = await pool.query<Booking>('SELECT * FROM bookings WHERE id = $1', [bookingId]);
  return rows[0] ?? null;
}

export async function cancelBooking(pool: Pool, bookingId: string): Promise<Booking | null> {
  const { rows } = await pool.query<Booking>(
    `UPDATE bookings SET status = 'cancelled', updated_at = NOW()
     WHERE id = $1 AND status NOT IN ('cancelled', 'expired')
     RETURNING *`,
    [bookingId]
  );
  return rows[0] ?? null;
}

export async function anonymizeBookings(pool: Pool, waId: string): Promise<number> {
  const { rowCount } = await pool.query(
    `UPDATE bookings SET wa_id = 'ANONYMIZED', updated_at = NOW() WHERE wa_id = $1`,
    [waId]
  );
  return rowCount ?? 0;
}
