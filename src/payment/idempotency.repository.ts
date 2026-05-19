import type { Pool } from 'pg';

export async function isEventProcessed(pool: Pool, eventId: string, source: string): Promise<boolean> {
  const { rows } = await pool.query(
    'SELECT 1 FROM processed_events WHERE event_id = $1 AND source = $2',
    [eventId, source]
  );
  return rows.length > 0;
}

export async function markEventProcessed(pool: Pool, eventId: string, source: string): Promise<void> {
  await pool.query(
    'INSERT INTO processed_events (event_id, source, processed_at) VALUES ($1, $2, NOW()) ON CONFLICT DO NOTHING',
    [eventId, source]
  );
}
