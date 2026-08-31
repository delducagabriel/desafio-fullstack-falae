import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import reviewsRoutes from '../src/routes/reviews.ts';
import healthRoutes from '../src/routes/health.ts';

// Mock do pool PostgreSQL
const mockPool = {
  query: async (sql: string, params?: any[]) => {
    // Mock responses baseado no SQL
    if (sql.includes('DELETE FROM reviews')) {
      return { rows: [] };
    }

    if (sql.includes('INSERT INTO reviews') && sql.includes('ON CONFLICT')) {
      // Simulate: first insert returns row, second returns empty (conflict)
      const externalId = params?.[0];
      
      // Se for a segunda chamada do mesmo ID, retorna empty (simula conflict)
      if (mockPool._insertedIds?.includes(externalId)) {
        return { rows: [] };
      }
      
      mockPool._insertedIds = mockPool._insertedIds || [];
      mockPool._insertedIds.push(externalId);

      return {
        rows: [
          {
            id: 'mock-uuid-' + Math.random().toString(36).slice(2, 9),
            external_id: externalId,
            idempotency_key: params?.[1],
            company_id: params?.[2],
            rating: params?.[3],
            comment: params?.[4],
            status: 'pending',
            attempts: 0,
            analysis: null,
            locked_by: null,
            locked_at: null,
            next_run_at: null,
            last_error: null,
            created_at: new Date().toISOString(),
            processed_at: null,
          },
        ],
      };
    }

    if (sql.includes('SELECT') && sql.includes('external_id')) {
      // GET existente por external_id (after conflict)
      const externalId = params?.[0];
      return {
        rows: [
          {
            id: 'mock-uuid-existing',
            external_id: externalId,
            idempotency_key: null,
            company_id: 'company-1',
            rating: 3,
            comment: 'Test comment',
            status: 'pending',
            attempts: 0,
            analysis: null,
            locked_by: null,
            locked_at: null,
            next_run_at: null,
            last_error: null,
            created_at: new Date().toISOString(),
            processed_at: null,
          },
        ],
      };
    }

    if (sql.includes('SELECT') && sql.includes('ORDER BY created_at DESC')) {
      // GET /reviews list
      return {
        rows: [
          {
            id: 'mock-uuid-b',
            external_id: 'order-b',
            rating: 3,
            status: 'pending',
            created_at: new Date(Date.now() - 1000).toISOString(),
          },
          {
            id: 'mock-uuid-a',
            external_id: 'order-a',
            rating: 5,
            status: 'completed',
            created_at: new Date(Date.now() - 2000).toISOString(),
          },
        ],
      };
    }

    if (sql.includes('COUNT(*)')) {
      // COUNT para paginação
      return {
        rows: [{ total: '2' }],
      };
    }

    if (sql.includes('SELECT') && sql.includes('FROM reviews WHERE id')) {
      // GET /reviews/:id detail
      const id = params?.[0];
      if (id === '00000000-0000-0000-0000-000000000000') {
        return { rows: [] }; // Not found
      }
      return {
        rows: [
          {
            id,
            external_id: 'order-detail-test',
            idempotency_key: null,
            company_id: 'company-1',
            rating: 4,
            comment: 'Quero ver o detalhe disto',
            status: 'pending',
            attempts: 0,
            analysis: null,
            locked_by: null,
            locked_at: null,
            next_run_at: null,
            last_error: null,
            created_at: new Date().toISOString(),
            processed_at: null,
          },
        ],
      };
    }

    return { rows: [] };
  },
  _insertedIds: [],
};

// Mock do módulo db.ts
import * as module from 'module';
const originalRequire = module.createRequire(import.meta.url);

// Setup: limpar IDs insertados antes de cada teste
test.beforeEach(() => {
  mockPool._insertedIds = [];
});

// Helpers
async function createApp() {
  const app = Fastify({ logger: false });
  app.register(cors, { origin: true });
  app.register(healthRoutes, { prefix: '/health' });
  app.register(reviewsRoutes, { prefix: '/reviews' });
  return app;
}

// Tests
test('POST /reviews — cria nova avaliação (202)', async () => {
  const app = await createApp();

  const response = await app.inject({
    method: 'POST',
    url: '/reviews',
    payload: {
      external_id: 'test-order-1',
      company_id: 'company-1',
      rating: 4,
      comment: 'Excelente atendimento, recomendo!',
    },
  });

  assert.equal(response.statusCode, 202);
  const body = JSON.parse(response.body);
  assert.equal(body.external_id, 'test-order-1');
  assert.equal(body.status, 'pending');
  assert.ok(body.id);

  await app.close();
});

test('POST /reviews — idempotência (200 na 2ª vez)', async () => {
  const app = await createApp();
  const payload = {
    external_id: 'test-order-2',
    company_id: 'company-1',
    rating: 3,
    comment: 'Bom, mas poderia melhorar',
  };

  // Primeira vez
  const res1 = await app.inject({
    method: 'POST',
    url: '/reviews',
    payload,
  });
  assert.equal(res1.statusCode, 202);
  const id1 = JSON.parse(res1.body).id;

  // Segunda vez (mesmo external_id) — vai retornar 200 porque já existe
  const res2 = await app.inject({
    method: 'POST',
    url: '/reviews',
    payload,
  });
  assert.equal(res2.statusCode, 200);
  const id2 = JSON.parse(res2.body).id;
  assert.equal(id1, id2);

  await app.close();
});

test('POST /reviews — validação (comentário muito curto)', async () => {
  const app = await createApp();

  const response = await app.inject({
    method: 'POST',
    url: '/reviews',
    payload: {
      external_id: 'test-order-3',
      company_id: 'company-1',
      rating: 5,
      comment: 'Bom', // ← Menos de 10 caracteres
    },
  });

  assert.equal(response.statusCode, 400);

  await app.close();
});

test('POST /reviews — validação (rating fora do range)', async () => {
  const app = await createApp();

  const response = await app.inject({
    method: 'POST',
    url: '/reviews',
    payload: {
      external_id: 'test-order-4',
      company_id: 'company-1',
      rating: 10, // ← Deve ser 1-5
      comment: 'Avaliação com rating inválido',
    },
  });

  assert.equal(response.statusCode, 400);

  await app.close();
});

test('POST /reviews — validação (campo faltando)', async () => {
  const app = await createApp();

  const response = await app.inject({
    method: 'POST',
    url: '/reviews',
    payload: {
      external_id: 'test-order-5',
      company_id: 'company-1',
      rating: 3,
      // ← Falta 'comment'
    },
  });

  assert.equal(response.statusCode, 400);

  await app.close();
});

test('GET /reviews — lista com paginação', async () => {
  const app = await createApp();

  const response = await app.inject({
    method: 'GET',
    url: '/reviews',
  });

  assert.equal(response.statusCode, 200);
  const body = JSON.parse(response.body);
  assert.ok(body.data);
  assert.ok(body.pagination);
  assert.ok(body.pagination.total !== undefined);

  await app.close();
});

test('GET /reviews/:id — detalhe completo', async () => {
  const app = await createApp();

  const response = await app.inject({
    method: 'GET',
    url: '/reviews/mock-uuid-test',
  });

  assert.equal(response.statusCode, 200);
  const body = JSON.parse(response.body);
  assert.ok(body.id);
  assert.ok(body.external_id);
  assert.equal(body.status, 'pending');

  await app.close();
});

test('GET /reviews/:id — não encontrada (404)', async () => {
  const app = await createApp();

  const response = await app.inject({
    method: 'GET',
    url: '/reviews/00000000-0000-0000-0000-000000000000',
  });

  assert.equal(response.statusCode, 404);

  await app.close();
});

test('GET /reviews/:id — UUID inválido (400)', async () => {
  const app = await createApp();

  const response = await app.inject({
    method: 'GET',
    url: '/reviews/not-a-uuid',
  });

  assert.equal(response.statusCode, 400);

  await app.close();
});

test('GET /health — healthcheck', async () => {
  const app = await createApp();

  const response = await app.inject({
    method: 'GET',
    url: '/health',
  });

  assert.equal(response.statusCode, 200);
  const body = JSON.parse(response.body);
  assert.ok(body.status);

  await app.close();
});

