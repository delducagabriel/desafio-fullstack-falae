import { pool } from './db.ts';

// Review claimed do banco — só os campos necessários pra processar.
export interface ClaimedReview {
  id: string;
  external_id: string;
  company_id: string;
  rating: number;
  comment: string;
  attempts: number;
}

/**
 * Tenta pegar o próximo review disponível para processar.
 *
 * Usa UPDATE...FROM (SELECT ... FOR UPDATE SKIP LOCKED) — uma única
 * operação atômica que seleciona, bloqueia e atualiza o status para
 * 'processing' ao mesmo tempo. SKIP LOCKED faz múltiplos workers não
 * pegarem o mesmo item, sem lock distribuído.
 *
 * Retorna null se a fila estiver vazia (ou todos os itens aguardando
 * backoff, com next_run_at no futuro).
 */
export async function claimNextReview(workerId: string): Promise<ClaimedReview | null> {
  const result = await pool.query<ClaimedReview>(
    `UPDATE reviews
       SET status      = 'processing',
           locked_by   = $1,
           locked_at   = now(),
           next_run_at = NULL,
           attempts    = attempts + 1
     WHERE id = (
       SELECT id FROM reviews
        WHERE status IN ('pending', 'retry_waiting')
          AND (next_run_at IS NULL OR next_run_at <= now())
        ORDER BY created_at
        FOR UPDATE SKIP LOCKED
        LIMIT 1
     )
     RETURNING id, external_id, company_id, rating, comment, attempts`,
    [workerId],
  );

  return result.rows[0] ?? null;
}

/**
 * Marca o review como completed e grava o resultado da análise.
 */
export async function completeReview(
  id: string,
  analysis: Record<string, unknown>,
): Promise<void> {
  await pool.query(
    `UPDATE reviews
       SET status       = 'completed',
           analysis     = $2,
           processed_at = now(),
           locked_by    = NULL,
           locked_at    = NULL,
           last_error   = NULL
     WHERE id = $1`,
    [id, JSON.stringify(analysis)],
  );
}

/**
 * Marca o review como failed permanentemente (tentativas esgotadas ou
 * erro não-transiente).
 */
export async function failReview(id: string, errorMessage: string): Promise<void> {
  await pool.query(
    `UPDATE reviews
       SET status       = 'failed',
           last_error   = $2,
           processed_at = now(),
           locked_by    = NULL,
           locked_at    = NULL
     WHERE id = $1`,
    [id, errorMessage],
  );
}

/**
 * Agenda uma nova tentativa: status volta para 'retry_waiting' com
 * next_run_at no futuro. O worker só vai pegá-lo quando o backoff expirar.
 */
export async function scheduleRetry(
  id: string,
  errorMessage: string,
  nextRunAt: Date,
): Promise<void> {
  await pool.query(
    `UPDATE reviews
       SET status      = 'retry_waiting',
           last_error  = $2,
           next_run_at = $3,
           locked_by   = NULL,
           locked_at   = NULL
     WHERE id = $1`,
    [id, errorMessage, nextRunAt],
  );
}