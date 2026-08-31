import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

// Duplicamos a função aqui porque ela não é exportada do worker.ts.
// Em um refactor futuro, valeria a pena extraí-la para um módulo próprio.
function calculateBackoff(
  attempts: number,
  retryAfterMs: number | undefined,
  baseMs: number,
  maxMs: number,
): number {
  if (retryAfterMs) {
    return Math.min(retryAfterMs, maxMs);
  }
  const delay = baseMs * Math.pow(2, attempts - 1);
  return Math.min(delay, maxMs);
}

describe('calculateBackoff — exponencial sem Retry-After', () => {
  const base = 2000;
  const max = 60000;

  test('attempts=1 → base (2^0 = 1)', () => {
    assert.equal(calculateBackoff(1, undefined, base, max), 2000);
  });

  test('attempts=2 → 2 * base (2^1 = 2)', () => {
    assert.equal(calculateBackoff(2, undefined, base, max), 4000);
  });

  test('attempts=3 → 4 * base (2^2 = 4)', () => {
    assert.equal(calculateBackoff(3, undefined, base, max), 8000);
  });

  test('attempts=4 → 8 * base (2^3 = 8)', () => {
    assert.equal(calculateBackoff(4, undefined, base, max), 16000);
  });

  test('attempts=5 → 16 * base (2^4 = 16)', () => {
    assert.equal(calculateBackoff(5, undefined, base, max), 32000);
  });

  test('attempts=10 → capped no máximo (2^9 = 512 → 60s)', () => {
    assert.equal(calculateBackoff(10, undefined, base, max), max);
  });
});

describe('calculateBackoff — respeita Retry-After quando fornecido', () => {
  const base = 2000;
  const max = 60000;

  test('Retry-After menor que backoff → usa Retry-After', () => {
    assert.equal(calculateBackoff(3, 3000, base, max), 3000);
  });

  test('Retry-After maior que teto → capped no máximo', () => {
    assert.equal(calculateBackoff(1, 120000, base, max), max);
  });

  test('Retry-After ignora attempts (não exponencia)', () => {
    // attempts=5 com Retry-After=3s → 3s, não 32s
    assert.equal(calculateBackoff(5, 3000, base, max), 3000);
  });
});