import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from './db.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));

export async function runMigrations(): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);

  const migrationsDir = join(__dirname, '..', '..', 'db', 'migrations');

  let files: string[];
  try {
    files = readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();
  } catch {
    console.warn('Pasta de migrations não encontrada:', migrationsDir);
    return;
  }

  if (files.length === 0) {
    console.log('Nenhuma migration encontrada.');
    return;
  }

  for (const file of files) {
    const already = await pool.query(
      'SELECT 1 FROM schema_migrations WHERE filename = $1',
      [file],
    );

    if (already.rowCount && already.rowCount > 0) continue;

    const sql = readFileSync(join(migrationsDir, file), 'utf-8');

    await pool.query('BEGIN');
    try {
      await pool.query(sql);
      await pool.query(
        'INSERT INTO schema_migrations (filename) VALUES ($1)',
        [file],
      );
      await pool.query('COMMIT');
      console.log(`Migration aplicada: ${file}`);
    } catch (err) {
      await pool.query('ROLLBACK');
      console.error(`Falha na migration ${file}:`, err);
      throw err;
    }
  }
}
