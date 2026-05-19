import { Router } from 'express';
import { stringify } from 'csv-stringify';
import rateLimit from 'express-rate-limit';
import type { Pool } from 'pg';
import logger from '../../shared/logger';
import { getCorrelationId } from '../../middleware/correlation-id';
import { hashWaId } from '../../shared/context';
import {
  findAllBookings,
  findBookingById,
  cancelBooking as repoCancelBooking,
} from '../../booking/booking.repository';
import { BookingAlreadyInactiveError, BookingNotFoundError, type BookingStatus } from '../../booking/types';

const VALID_STATUSES: BookingStatus[] = ['pending', 'confirmed', 'expired', 'cancelled'];

const adminRateLimit = rateLimit({
  windowMs: 60_000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => {
    res.status(429).json({
      type: 'about:blank', title: 'Too Many Requests', status: 429,
      detail: 'Rate limit exceeded', instance: '/api/v1/admin/bookings',
    });
  },
});

function rfc7807(res: ReturnType<Router['use']>, status: number, title: string, detail: string, instance: string): void {
  (res as unknown as import('express').Response).status(status).json({
    type: 'about:blank', title, status, detail, instance,
  });
}

export function createAdminBookingsRouter(pool: Pool): Router {
  const router = Router();
  router.use(adminRateLimit);

  router.get('/', async (req, res) => {
    const format = req.query.format as string | undefined;
    const status = req.query.status as string | undefined;
    const date = req.query.date as string | undefined;
    const resourceId = req.query.resource_id as string | undefined;

    if (status && !VALID_STATUSES.includes(status as BookingStatus)) {
      res.status(400).json({
        type: 'about:blank', title: 'Bad Request', status: 400,
        detail: `Invalid status: ${status}`, instance: '/api/v1/admin/bookings',
      });
      return;
    }
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      res.status(400).json({
        type: 'about:blank', title: 'Bad Request', status: 400,
        detail: 'date must be in YYYY-MM-DD format', instance: '/api/v1/admin/bookings',
      });
      return;
    }

    if (format === 'csv') {
      const { bookings } = await findAllBookings(pool, { status: status as BookingStatus, date, resourceId }, { page: 1, pageSize: 100000 });
      const dateStr = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="reservas-${dateStr}.csv"`);
      stringify(
        bookings.map((b) => ({
          id: b.id,
          resource_id: b.resource_id,
          date: b.date,
          time_slot: b.time_slot,
          status: b.status,
          created_at: b.created_at,
        })),
        { header: true, columns: ['id', 'resource_id', 'date', 'time_slot', 'status', 'created_at'] },
        (err, output) => {
          if (err) { res.status(500).end(); return; }
          res.end(output);
        }
      );
      return;
    }

    const page = Math.max(1, parseInt((req.query.page as string) ?? '1', 10) || 1);
    const pageSize = Math.min(200, Math.max(1, parseInt((req.query.pageSize as string) ?? '50', 10) || 50));

    const { bookings, total } = await findAllBookings(
      pool,
      { status: status as BookingStatus, date, resourceId },
      { page, pageSize }
    );

    logger.info({ event: 'admin.bookings.list', count: bookings.length, correlationId: getCorrelationId() });

    res.json({
      data: bookings.map((b) => ({ ...b, wa_id: hashWaId(b.wa_id) })),
      meta: { total, page, pageSize },
    });
  });

  router.get('/:id', async (req, res) => {
    const booking = await findBookingById(pool, req.params.id);
    if (!booking) {
      res.status(404).json({
        type: 'about:blank', title: 'Not Found', status: 404,
        detail: `Booking ${req.params.id} not found`, instance: req.path,
      });
      return;
    }
    res.json({ ...booking, wa_id: hashWaId(booking.wa_id) });
  });

  router.patch('/:id', async (req, res) => {
    const { status } = req.body as Record<string, unknown>;
    if (status !== 'cancelled') {
      res.status(400).json({
        type: 'about:blank', title: 'Bad Request', status: 400,
        detail: 'Only status transition to "cancelled" is allowed', instance: req.path,
      });
      return;
    }

    const existing = await findBookingById(pool, req.params.id);
    if (!existing) {
      res.status(404).json({
        type: 'about:blank', title: 'Not Found', status: 404,
        detail: `Booking ${req.params.id} not found`, instance: req.path,
      });
      return;
    }

    if (existing.status === 'cancelled' || existing.status === 'expired') {
      res.status(409).json({
        type: 'about:blank', title: 'Conflict', status: 409,
        detail: 'Booking is already cancelled or expired', instance: req.path,
      });
      return;
    }

    const cancelled = await repoCancelBooking(pool, req.params.id);
    if (!cancelled) {
      res.status(409).json({
        type: 'about:blank', title: 'Conflict', status: 409,
        detail: 'Booking could not be cancelled', instance: req.path,
      });
      return;
    }

    logger.info({ event: 'booking.cancelled_by_admin', bookingId: req.params.id, correlationId: getCorrelationId() });
    res.json({ ...cancelled, wa_id: hashWaId(cancelled.wa_id) });
  });

  return router;
}

// Suppress unused import warnings — exported for error type usage
export { BookingNotFoundError, BookingAlreadyInactiveError };
