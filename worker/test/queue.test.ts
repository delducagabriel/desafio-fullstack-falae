import assert from 'node:assert/strict';
import test from 'node:test';
import { pool } from '../src/db.ts';
import {
  claimNextReview,
  completeReview,
  scheduleRetry,
  failReview,
} from '../src/queue.ts';

// Setup: cada teste começa com DB limpo
test.beforeEach(async () => {
  await pool.query('DELETE FROM reviews');
});

test.afterEach(async () => {
  await pool.query('DELETE FROM reviews');
});

// Helper para criar review de teste
async function createTestReview(externalId: string, status = 'pending') {
  const result = await pool.query(
    `INSERT INTO reviews (external_id, company_id, rating, comment, status)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, external_id, company_id, rating, comment, attempts, status`,
    [externalId, 'company-1', 4, 'Test comment', status],
  );
  return result.rows[0];
}

// Tests
test('claimNextReview — pega review pending e muda para processing', async () => {
  const review = await createTestReview('order-1', 'pending');

  const claimed = await claimNextReview('worker-1');

  assert.ok(claimed);
  assert.equal(claimed.external_id, 'order-1');
  assert.equal(claimed.attempts, 1); // ← Incrementa

  // Verificar no banco
  const updated = await pool.query(
    'SELECT status, locked_by FROM reviews WHERE id = $1',
    [review.id],
  );
  assert.equal(updated.rows[0].status, 'processing');
  assert.equal(updated.rows[0].locked_by, 'worker-1');
});

test('claimNextReview — retorna null se fila vazia', async () => {
  const claimed = await claimNextReview('worker-1');
  assert.equal(claimed, null);
});

test('claimNextReview — respeita next_run_at (não pega se futuro)', async () => {
  const future = new Date(Date.now() + 60000); // 1 min no futuro

  await pool.query(
    `INSERT INTO reviews (external_id, company_id, rating, comment, status, next_run_at)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    ['order-2', 'company-1', 4, 'Test', 'retry_waiting', future],
  );

  const claimed = await claimNextReview('worker-1');
  assert.equal(claimed, null); // ← Não pegou porque está agendado no futuro
});

test('completeReview — marca como concluído com análise', async () => {
  const review = await createTestReview('order-3');

  const analysis = {
    sentiment: 'positive',
    category: 'food',
    confidence: 0.95,
    matched_keywords: ['delicioso', 'recomendo'],
  };

  await completeReview(review.id, analysis);

  const result = await pool.query(
    'SELECT status, analysis, processed_at FROM reviews WHERE id = $1',
    [review.id],
  );

  assert.equal(result.rows[0].status, 'completed');
  assert.ok(result.rows[0].analysis);
  assert.ok(result.rows[0].processed_at);

  // Verificar conteúdo da análise
  const storedAnalysis = result.rows[0].analysis;
  assert.equal(storedAnalysis.sentiment, 'positive');
});

test('failReview — marca como falhado com mensagem', async () => {
  const review = await createTestReview('order-4');

  const errorMsg = 'Max retries exhausted: Rate limited';
  await failReview(review.id, errorMsg);

  const result = await pool.query(
    'SELECT status, last_error, processed_at FROM reviews WHERE id = $1',
    [review.id],
  );

  assert.equal(result.rows[0].status, 'failed');
  assert.equal(result.rows[0].last_error, errorMsg);
  assert.ok(result.rows[0].processed_at);
});

test('scheduleRetry — agenda próxima tentativa com delay', async () => {
  const review = await createTestReview('order-5');

  const delay = 5000; // 5s
  const nextRunAt = new Date(Date.now() + delay);
  const errorMsg = 'Temporary error, retrying...';

  await scheduleRetry(review.id, errorMsg, nextRunAt);

  const result = await pool.query(
    'SELECT status, last_error, next_run_at, attempts FROM reviews WHERE id = $1',
    [review.id],
  );

  assert.equal(result.rows[0].status, 'retry_waiting');
  assert.equal(result.rows[0].last_error, errorMsg);
  assert.ok(result.rows[0].next_run_at);
  // next_run_at deve estar no futuro
  assert.ok(new Date(result.rows[0].next_run_at) > new Date());
});

test('Backoff exponencial — calcula delay correto', () => {
  // Simular cálculo de backoff (como no worker.ts)
  const baseMs = 2000;
  const maxMs = 60000;

  function calculateBackoff(attempts: number): number {
    const delay = baseMs * Math.pow(2, attempts - 1);
    return Math.min(delay, maxMs);
  }

  // Verificar progressão
  assert.equal(calculateBackoff(1), 2000); // 2^0 = 1
  assert.equal(calculateBackoff(2), 4000); // 2^1 = 2
  assert.equal(calculateBackoff(3), 8000); // 2^2 = 4
  assert.equal(calculateBackoff(4), 16000); // 2^3 = 8
  assert.equal(calculateBackoff(5), 32000); // 2^4 = 16
  // (capped ao máximo: 60s)
  assert.equal(calculateBackoff(10), maxMs); // 2^9 = 512 → capped
});

test('Fluxo completo — claim → complete → verifica status', async () => {
  const review = await createTestReview('order-e2e-1');

  // 1. Claim
  const claimed = await claimNextReview('worker-1');
  assert.ok(claimed, 'deveria ter pego a review criada');
  assert.equal(claimed.external_id, 'order-e2e-1');
  assert.equal(claimed.attempts, 1);

  // 2. Process (simular sucesso)
  const analysis = {
    sentiment: 'neutral',
    category: 'general',
    confidence: 0.5,
    matched_keywords: [],
  };
  await completeReview(claimed.id, analysis);

  // 3. Verify
  const final = await pool.query(
    'SELECT status, analysis FROM reviews WHERE id = $1',
    [claimed.id],
  );
  assert.equal(final.rows[0].status, 'completed');
  assert.ok(final.rows[0].analysis.sentiment);
});

test('Fluxo completo — claim → retry → agenda próxima', async () => {
  const review = await createTestReview('order-e2e-2');

  // 1. Claim
  const claimed = await claimNextReview('worker-1');
  assert.ok(claimed, 'deveria ter pego a review criada');

  // 2. Error transiente → schedule retry
  const nextRun = new Date(Date.now() + 4000); // 4s depois
  await scheduleRetry(claimed.id, 'Rate limited (429)', nextRun);

  // 3. Verify
  const result = await pool.query(
    'SELECT status, last_error, next_run_at, attempts FROM reviews WHERE id = $1',
    [claimed.id],
  );
  assert.equal(result.rows[0].status, 'retry_waiting');
  assert.equal(result.rows[0].attempts, 1);
  assert.ok(result.rows[0].next_run_at);

  // 4. Simular segunda tentativa (clock avança)
  const nextClaimed = await claimNextReview('worker-2');
  // Se tivéssemos viajado no tempo e next_run_at passasse, seria pego
  // Por enquanto, próxima tentativa ainda não seria pega (ainda está no futuro)
  assert.equal(nextClaimed, null);
});