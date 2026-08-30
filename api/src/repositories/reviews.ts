import { pool } from '../db.ts';
import type {
  Review,
  CreateReviewInput,
  CreateReviewResult,
  ReviewListItem,
  ReviewListResult,
} from '../types.ts';

// Colunas completas — usadas no POST (pós-conflito) e no GET /:id.
// Manter em string única evita divergência entre SELECT e RETURNING.
const FULL_COLUMNS = `
  id, external_id, idempotency_key, company_id, rating, comment,
  status, attempts, analysis, locked_by, locked_at, next_run_at,
  last_error, created_at, processed_at
`;

/**
 * Cria uma avaliação de forma idempotente.
 *
 * Estratégia: INSERT ... ON CONFLICT (external_id) DO NOTHING.
 * - Se o external_id é novo → insere e retorna a linha (created = true).
 * - Se já existe → o INSERT "falha" silenciosamente (0 linhas) e
 *   buscamos o registro atual (created = false).
 *
 * A UNIQUE constraint em external_id é quem garante a dedup no nível
 * do banco — a aplicação não precisa de lock manual. O idempotency_key
 * é guardado só como metadado (decisão da Fase 1), sem cross-check.
 */
export async function createReview(input: CreateReviewInput): Promise<CreateReviewResult> {
  const { external_id, company_id, rating, comment, idempotency_key } = input;

  const insert = await pool.query(
    `INSERT INTO reviews (external_id, idempotency_key, company_id, rating, comment)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (external_id) DO NOTHING
     RETURNING ${FULL_COLUMNS}`,
    [external_id, idempotency_key ?? null, company_id, rating, comment],
  );

  if (insert.rows.length > 0) {
    return { review: insert.rows[0] as Review, created: true };
  }

  const existing = await pool.query<Review>(
    `SELECT ${FULL_COLUMNS} FROM reviews WHERE external_id = $1`,
    [external_id],
  );

  return { review: existing.rows[0], created: false };
}

/**
 * Lista avaliações ordenadas por created_at (desc), com paginação.
 * Retorna só os campos necessários pra visão principal da tela.
 */
export async function listReviews(limit: number, offset: number): Promise<ReviewListResult> {
  const data = await pool.query<ReviewListItem>(
    `SELECT id, external_id, rating, status, created_at
     FROM reviews
     ORDER BY created_at DESC
     LIMIT $1 OFFSET $2`,
    [limit, offset],
  );

  const count = await pool.query<{ total: string }>(
    `SELECT COUNT(*)::text AS total FROM reviews`,
  );

  return {
    data: data.rows,
    pagination: { limit, offset, total: Number(count.rows[0].total) },
  };
}

/**
 * Busca uma avaliação pelo id interno (uuid). null se não existir.
 */
export async function findReviewById(id: string): Promise<Review | null> {
  const result = await pool.query<Review>(
    `SELECT ${FULL_COLUMNS} FROM reviews WHERE id = $1`,
    [id],
  );
  return result.rows[0] ?? null;
}
