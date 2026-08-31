import { describe, test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { config } from '../src/config.ts';
import { analyzeReview, AnalyzeError, type AnalysisResult } from '../src/analyze-client.ts';

// Setup: mocka globalThis.fetch e controla o config

const originalFetch = globalThis.fetch;

// Input válido reutilizável — segue o exemplo canônico do enunciado.
const validInput = {
  externalId: 'review-order-123',
  companyId: 'company-456',
  rating: 2,
  comment: 'O pedido demorou muito e chegou frio.',
};

// Resposta válida reutilizável — o formato que o mock-analysis-api retorna.
const validMockResult: AnalysisResult = {
  request_id: 'req-001',
  review_id: 'review-order-123',
  analysis: {
    sentiment: 'negative',
    category: 'delivery',
    confidence: 0.91,
    matched_keywords: ['demorou', 'frio'],
  },
  processing_time_ms: 500,
  processed_at: '2026-08-31T17:00:00Z',
};

// Helper: constrói uma Response JSON com status e headers opcionais.
function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

before(() => {
  // URLs e timeouts previsíveis para os testes.
  config.analyzeApiUrl = 'http://test:4000';
  config.analyzeTimeoutMs = 5000;
  config.backoffBaseMs = 2000;
  config.backoffMaxMs = 60000;
});

after(() => {
  globalThis.fetch = originalFetch;
});

beforeEach(() => {
  // Cada teste começa com config limpo (sem cenário forçado).
  config.mockScenario = '';
  config.clientId = '';
});

// Caminho feliz

describe('analyzeReview — caminho feliz', () => {
  test('200 com JSON válido → retorna AnalysisResult com campos corretos', async () => {
    globalThis.fetch = async () => jsonResponse(validMockResult);

    const result = await analyzeReview(validInput);

    assert.equal(result.analysis.sentiment, 'negative');
    assert.equal(result.analysis.category, 'delivery');
    assert.equal(result.analysis.confidence, 0.91);
    assert.deepEqual(result.analysis.matched_keywords, ['demorou', 'frio']);
  });

  test('mapeia payload: external_id→review_id, comment→text', async () => {
    let capturedBody: string | undefined;

    globalThis.fetch = async (_url, init) => {
      capturedBody = init?.body as string;
      return jsonResponse(validMockResult);
    };

    await analyzeReview(validInput);

    const parsed = JSON.parse(capturedBody!);
    assert.equal(parsed.review_id, 'review-order-123');
    assert.equal(parsed.text, 'O pedido demorou muito e chegou frio.');
    assert.equal(parsed.company_id, 'company-456');
    assert.equal(parsed.rating, 2);
    // O payload NÃO deve conter os nomes do nosso domínio.
    assert.equal(parsed.external_id, undefined);
    assert.equal(parsed.comment, undefined);
  });
});

// Erros transitórios (retryable: true)

describe('analyzeReview — erros transitórios (retryable)', () => {
  test('timeout (AbortError) → retryable true, sem retryAfterMs', async () => {
    globalThis.fetch = async () => {
      const err = new Error('aborted');
      err.name = 'AbortError';
      throw err;
    };

    try {
      await analyzeReview(validInput);
      assert.fail('deveria ter lançado AnalyzeError');
    } catch (err) {
      assert.ok(err instanceof AnalyzeError);
      assert.equal(err.retryable, true);
      assert.equal(err.retryAfterMs, undefined);
      assert.match(err.message, /Timeout/i);
    }
  });

  test('erro de rede (TypeError) → retryable true, sem retryAfterMs', async () => {
    globalThis.fetch = async () => {
      throw new TypeError('fetch failed');
    };

    try {
      await analyzeReview(validInput);
      assert.fail('deveria ter lançado AnalyzeError');
    } catch (err) {
      assert.ok(err instanceof AnalyzeError);
      assert.equal(err.retryable, true);
      assert.equal(err.retryAfterMs, undefined);
      assert.match(err.message, /rede/i);
    }
  });

  test('429 com Retry-After → retryable true + retryAfterMs do header', async () => {
    globalThis.fetch = async () =>
      new Response('rate limited', {
        status: 429,
        headers: { 'retry-after': '3' },
      });

    try {
      await analyzeReview(validInput);
      assert.fail('deveria ter lançado AnalyzeError');
    } catch (err) {
      assert.ok(err instanceof AnalyzeError);
      assert.equal(err.retryable, true);
      assert.equal(err.retryAfterMs, 3000);
    }
  });

  test('429 sem Retry-After → fallback para backoffBaseMs', async () => {
    globalThis.fetch = async () => new Response('rate limited', { status: 429 });

    try {
      await analyzeReview(validInput);
      assert.fail('deveria ter lançado AnalyzeError');
    } catch (err) {
      assert.ok(err instanceof AnalyzeError);
      assert.equal(err.retryable, true);
      assert.equal(err.retryAfterMs, config.backoffBaseMs);
    }
  });

  test('503 → retryable true, sem retryAfterMs', async () => {
    globalThis.fetch = async () =>
      jsonResponse(
        { error: { code: 'ANALYSIS_SERVICE_UNAVAILABLE', message: 'indisponível' } },
        503,
      );

    try {
      await analyzeReview(validInput);
      assert.fail('deveria ter lançado AnalyzeError');
    } catch (err) {
      assert.ok(err instanceof AnalyzeError);
      assert.equal(err.retryable, true);
      assert.equal(err.retryAfterMs, undefined);
    }
  });

  test('500 → retryable true', async () => {
    globalThis.fetch = async () => new Response('internal error', { status: 500 });

    try {
      await analyzeReview(validInput);
      assert.fail('deveria ter lançado AnalyzeError');
    } catch (err) {
      assert.ok(err instanceof AnalyzeError);
      assert.equal(err.retryable, true);
    }
  });
});

// Erros permanentes (retryable: false)

describe('analyzeReview — erros permanentes (não retryable)', () => {
  test('400 → retryable false', async () => {
    globalThis.fetch = async () => new Response('bad request', { status: 400 });

    try {
      await analyzeReview(validInput);
      assert.fail('deveria ter lançado AnalyzeError');
    } catch (err) {
      assert.ok(err instanceof AnalyzeError);
      assert.equal(err.retryable, false);
    }
  });

  test('404 → retryable false', async () => {
    globalThis.fetch = async () => new Response('not found', { status: 404 });

    try {
      await analyzeReview(validInput);
      assert.fail('deveria ter lançado AnalyzeError');
    } catch (err) {
      assert.ok(err instanceof AnalyzeError);
      assert.equal(err.retryable, false);
    }
  });

  test('200 com JSON inválido → retryable false (resposta quebrada)', async () => {
    globalThis.fetch = async () => new Response('isso não é JSON', { status: 200 });

    try {
      await analyzeReview(validInput);
      assert.fail('deveria ter lançado AnalyzeError');
    } catch (err) {
      assert.ok(err instanceof AnalyzeError);
      assert.equal(err.retryable, false);
      assert.match(err.message, /inválid/i);
    }
  });
});

// Headers de teste (integração com a API fake)

describe('analyzeReview — headers de teste', () => {
  test('envia x-mock-scenario quando configurado', async () => {
    config.mockScenario = 'server-error';
    let capturedInit: RequestInit | undefined;

    globalThis.fetch = async (_url, init) => {
      capturedInit = init;
      return jsonResponse(validMockResult);
    };

    await analyzeReview(validInput);

    const headers = new Headers(capturedInit?.headers);
    assert.equal(headers.get('x-mock-scenario'), 'server-error');
  });

  test('NÃO envia x-mock-scenario quando vazio', async () => {
    config.mockScenario = '';
    let capturedInit: RequestInit | undefined;

    globalThis.fetch = async (_url, init) => {
      capturedInit = init;
      return jsonResponse(validMockResult);
    };

    await analyzeReview(validInput);

    const headers = new Headers(capturedInit?.headers);
    assert.equal(headers.get('x-mock-scenario'), null);
  });

  test('envia x-client-id quando configurado', async () => {
    config.clientId = 'test-client-001';
    let capturedInit: RequestInit | undefined;

    globalThis.fetch = async (_url, init) => {
      capturedInit = init;
      return jsonResponse(validMockResult);
    };

    await analyzeReview(validInput);

    const headers = new Headers(capturedInit?.headers);
    assert.equal(headers.get('x-client-id'), 'test-client-001');
  });
});