import logger from '../shared/logger';

const REQUIRED_ENV_VARS = [
  'DATABASE_URL',
  'WA_PHONE_NUMBER_ID',
  'WA_ACCESS_TOKEN',
  'WA_APP_SECRET',
  'WA_VERIFY_TOKEN',
  'MP_ACCESS_TOKEN',
  'MP_WEBHOOK_SECRET',
];

export function validateEnv(): void {
  const missing = REQUIRED_ENV_VARS.filter((key) => !process.env[key]);
  if (missing.length > 0) {
    logger.fatal({ missing }, 'Missing required environment variables');
    process.exit(1);
  }
}
