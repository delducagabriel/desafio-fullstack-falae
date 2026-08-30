import pg from 'pg';
import { config } from './config.ts';

const { Pool } = pg;

export const pool = new Pool({
  host: config.postgres.host,
  port: config.postgres.port,
  user: config.postgres.user,
  password: config.postgres.password,
  database: config.postgres.database,
});

pool.on('error', (err) => {
  console.error('Erro inesperado no pool do Postgres:', err);
});
