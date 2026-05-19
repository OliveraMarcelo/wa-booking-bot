import type { Pool } from 'pg';
import logger from '../shared/logger';
import { hashWaId } from '../shared/context';
import { ConversationStep, type ConversationState } from './types';

export async function loadState(pool: Pool, waId: string): Promise<ConversationState> {
  const { rows } = await pool.query<{
    wa_id: string;
    step: string;
    context: Record<string, unknown>;
    updated_at: Date;
  }>(
    `INSERT INTO conversation_states (wa_id, step, context)
     VALUES ($1, $2, $3)
     ON CONFLICT (wa_id) DO UPDATE SET updated_at = conversation_states.updated_at
     RETURNING wa_id, step, context, updated_at`,
    [waId, ConversationStep.WELCOME, '{}']
  );
  const row = rows[0];
  return {
    waId: row.wa_id,
    step: row.step as ConversationStep,
    context: row.context,
    updatedAt: row.updated_at,
  };
}

export async function saveState(
  pool: Pool,
  waId: string,
  step: ConversationStep,
  context: Record<string, unknown>
): Promise<void> {
  await pool.query(
    `INSERT INTO conversation_states (wa_id, step, context)
     VALUES ($1, $2, $3)
     ON CONFLICT (wa_id) DO UPDATE SET step = $2, context = $3, updated_at = NOW()`,
    [waId, step, JSON.stringify(context)]
  );
  logger.debug({ event: 'conversation.state_saved', waId: hashWaId(waId), step });
}

export async function deleteConversationState(pool: Pool, waId: string): Promise<number> {
  const { rowCount } = await pool.query('DELETE FROM conversation_states WHERE wa_id = $1', [waId]);
  return rowCount ?? 0;
}
