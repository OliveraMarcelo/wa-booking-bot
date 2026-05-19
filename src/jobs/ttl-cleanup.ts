import type { Pool, PoolClient } from 'pg';
import logger from '../shared/logger';
import { hashWaId } from '../shared/context';
import type { MessagingService } from '../conversation/types';
import type { BusinessConfig } from '../config/types';
import type { Booking } from '../booking/types';

const TTL_ADVISORY_LOCK_KEY = 12345;
const TTL_JOB_INTERVAL_MS = parseInt(process.env.TTL_JOB_INTERVAL_MS ?? '120000', 10);

export async function runTtlCleanup(
  pool: Pool,
  messagingService: MessagingService,
  _config: BusinessConfig
): Promise<void> {
  let client: PoolClient | null = null;
  try {
    client = await pool.connect();

    const { rows: lockRows } = await client.query<{ acquired: boolean }>(
      'SELECT pg_try_advisory_lock($1) AS acquired',
      [TTL_ADVISORY_LOCK_KEY]
    );
    if (!lockRows[0]?.acquired) {
      logger.debug({ event: 'ttl_cleanup.skipped', reason: 'lock_not_acquired' });
      return;
    }

    const { rows: expired } = await client.query<Booking>(
      `UPDATE bookings SET status = 'expired', updated_at = NOW()
       WHERE status = 'pending' AND expires_at < NOW()
       RETURNING *`
    );

    logger.info({ event: 'ttl_cleanup.expired', count: expired.length });

    for (const booking of expired) {
      try {
        await messagingService.sendExpiryNotification(booking.wa_id, booking);
        logger.info({ event: 'ttl_cleanup.notification_sent', waId: hashWaId(booking.wa_id) });
      } catch (err) {
        logger.error({ event: 'ttl_cleanup.notification_failed', waId: hashWaId(booking.wa_id), err });
      }
    }
  } catch (err) {
    logger.error({ event: 'ttl_cleanup.error', err });
  } finally {
    if (client) {
      try {
        await client.query('SELECT pg_advisory_unlock($1)', [TTL_ADVISORY_LOCK_KEY]);
      } catch (_) {
        // lock release best-effort
      }
      client.release();
    }
  }
}

export function scheduleTtlJob(
  pool: Pool,
  messagingService: MessagingService,
  config: BusinessConfig
): NodeJS.Timeout {
  logger.info({ event: 'ttl_job.scheduled', intervalMs: TTL_JOB_INTERVAL_MS });
  return setInterval(() => {
    void runTtlCleanup(pool, messagingService, config);
  }, TTL_JOB_INTERVAL_MS);
}
