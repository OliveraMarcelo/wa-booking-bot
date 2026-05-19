import http from 'http';
import logger from './shared/logger';
import { pool } from './db/pool';
import { runMigrations } from './db/migrate';
import { validateEnv } from './config/env';
import { loadConfig } from './config/loader';
import { createApp } from './app';
import { scheduleTtlJob } from './jobs/ttl-cleanup';

const PORT = process.env.PORT ?? '3000';

let server!: http.Server;
let ttlTimer: NodeJS.Timeout | undefined;

function gracefulShutdown(): void {
  logger.info('Shutting down gracefully...');
  if (ttlTimer) clearInterval(ttlTimer);
  const shutdownTimeout = setTimeout(() => {
    logger.error('Graceful shutdown timed out, forcing exit');
    process.exit(1);
  }, 10000);
  server.close(async () => {
    clearTimeout(shutdownTimeout);
    await pool.end();
    process.exit(0);
  });
}

async function main(): Promise<void> {
  validateEnv();
  const config = loadConfig();
  await runMigrations();
  const { app, messagingService } = createApp(config);
  server = app.listen(PORT, () => {
    logger.info({ port: PORT }, 'Server listening');
    ttlTimer = scheduleTtlJob(pool, messagingService, config);
  });
}

process.on('uncaughtException', (err) => {
  logger.fatal({ err }, 'Uncaught exception');
  process.exit(1);
});

process.on('unhandledRejection', (reason) => {
  logger.fatal({ reason }, 'Unhandled rejection');
  process.exit(1);
});

process.on('SIGTERM', gracefulShutdown);
process.on('SIGINT', gracefulShutdown);

main().catch((err) => {
  logger.fatal({ err }, 'Fatal startup error');
  process.exit(1);
});
