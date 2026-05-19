import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { GenericContainer, type StartedTestContainer } from 'testcontainers';
import { Pool } from 'pg';
import { loadState, saveState } from '../../src/conversation/state.repository';
import { ConversationStep } from '../../src/conversation/types';
import { runMigrations } from '../../src/db/migrate';

vi.mock('../../src/shared/logger', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), fatal: vi.fn() },
}));

let container: StartedTestContainer;
let pool: Pool;

beforeAll(async () => {
  container = await new GenericContainer('postgres:16-alpine')
    .withEnvironment({ POSTGRES_USER: 'test', POSTGRES_PASSWORD: 'test', POSTGRES_DB: 'testdb' })
    .withExposedPorts(5432)
    .start();

  const host = container.getHost();
  const port = container.getMappedPort(5432);
  const url = `postgresql://test:test@${host}:${port}/testdb`;
  process.env.DATABASE_URL = url;
  pool = new Pool({ connectionString: url });
  await runMigrations();
}, 90000);

afterAll(async () => {
  await pool.end();
  await container.stop();
});

describe('state.repository', () => {
  it('loadState con waId nuevo → crea estado con WELCOME', async () => {
    const state = await loadState(pool, 'wa-nuevo-usuario');
    expect(state.step).toBe(ConversationStep.WELCOME);
    expect(state.waId).toBe('wa-nuevo-usuario');
    expect(state.context).toEqual({});
  });

  it('saveState + loadState → retorna estado actualizado', async () => {
    await saveState(pool, 'wa-test-1', ConversationStep.SELECT_DATE, { date: '15/06' });
    const state = await loadState(pool, 'wa-test-1');
    expect(state.step).toBe(ConversationStep.SELECT_DATE);
    expect(state.context).toEqual({ date: '15/06' });
  });

  it('saveState con waId existente → actualiza sin duplicar (upsert correcto)', async () => {
    await saveState(pool, 'wa-upsert', ConversationStep.MAIN_MENU, {});
    await saveState(pool, 'wa-upsert', ConversationStep.SELECT_RESOURCE, { resourceId: 'cancha-1' });
    const state = await loadState(pool, 'wa-upsert');
    expect(state.step).toBe(ConversationStep.SELECT_RESOURCE);
    const { rows } = await pool.query(
      'SELECT COUNT(*) FROM conversation_states WHERE wa_id = $1',
      ['wa-upsert']
    );
    expect(rows[0].count).toBe('1');
  });
});
