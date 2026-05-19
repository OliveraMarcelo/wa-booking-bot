import express from 'express';
import { pool } from '../db/pool';
import logger from '../shared/logger';
import { getCorrelationId } from '../middleware/correlation-id';

export const HEALTH_DB_TIMEOUT_MS = Number(process.env.HEALTH_DB_TIMEOUT_MS ?? 2000);

export const healthRouter = express.Router();

healthRouter.get('/', async (_req, res) => {
  try {
    await Promise.race([
      pool.query('SELECT 1'),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('DB health check timeout')), HEALTH_DB_TIMEOUT_MS)
      ),
    ]);
    res.status(200).json({ status: 'ok', db: 'connected', uptime: Math.floor(process.uptime()) });
  } catch (err) {
    logger.error({ err, correlationId: getCorrelationId() }, 'Health check DB error');
    res.status(503).json({ status: 'degraded', db: 'disconnected' });
  }
});
