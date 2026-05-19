import path from 'path';
import migrate from 'node-pg-migrate';
import logger from '../shared/logger';

export async function runMigrations(): Promise<void> {
  logger.info('Running database migrations...');
  await migrate({
    databaseUrl: process.env.DATABASE_URL!,
    migrationsTable: 'pgmigrations',
    dir: path.join(process.cwd(), 'migrations'),
    direction: 'up',
    count: Infinity,
    verbose: false,
  });
  logger.info('Migrations complete');
}
