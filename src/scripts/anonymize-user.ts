import { Pool } from 'pg';
import { runMigrations } from '../db/migrate';
import { anonymizeUserData } from '../booking/booking.service';

const waId = process.argv[2];

if (!waId) {
  console.error('Uso: anonymize-user <waId>');
  process.exit(1);
}

async function main(): Promise<void> {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    await runMigrations();
    await anonymizeUserData(pool, waId);
    console.log(`Usuario ${waId} anonimizado correctamente.`);
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Error al anonimizar:', err);
  process.exit(1);
});
