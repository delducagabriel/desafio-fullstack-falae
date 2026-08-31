import type { FastifyPluginAsync } from 'fastify';
import { createReview, listReviews, findReviewById } from '../repositories/reviews.ts';

const UUID_RE =
  '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

const reviewsRoutes: FastifyPluginAsync = async (app) => {
  // POST /reviews — cadastra uma avaliação (idempotente por external_id).
  app.post<{
    Body: {
      external_id: string;
      company_id: string;
      rating: number;
      comment: string;
    };
    Headers: { 'idempotency-key'?: string };
  }>(
    '/',
    {
      schema: {
        body: {
          type: 'object',
          required: ['external_id', 'company_id', 'rating', 'comment'],
          properties: {
            external_id: { type: 'string', minLength: 3, maxLength: 256 },
            company_id: { type: 'string', minLength: 2, maxLength: 256 },
            rating: { type: 'integer', minimum: 1, maximum: 5 },
            comment: { type: 'string', minLength: 10, maxLength: 1000 },
          },
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      const { external_id, company_id, rating, comment } = request.body;
      const idempotency_key = request.headers['idempotency-key'];

      const { review, created } = await createReview({
        external_id,
        company_id,
        rating,
        comment,
        idempotency_key: idempotency_key ?? null,
      });

      const payload = {
        id: review.id,
        external_id: review.external_id,
        status: review.status,
      };

      return reply.code(created ? 202 : 200).send(payload);
    },
  );

  // GET /reviews — lista avaliações (visão principal da tela).
  app.get<{ Querystring: { limit?: string; offset?: string } }>(
    '/',
    {
      schema: {
        querystring: {
          type: 'object',
          properties: {
            limit: { type: 'integer', minimum: 1, maximum: 100 },
            offset: { type: 'integer', minimum: 0 },
          },
          additionalProperties: false,
        },
      },
    },
    async (request) => {
      const limit = request.query.limit ? Number(request.query.limit) : 50;
      const offset = request.query.offset ? Number(request.query.offset) : 0;
      return listReviews(limit, offset);
    },
  );

  // GET /reviews/:id — detalhe completo (inclui analysis, attempts, last_error).
  // O :id é validado como UUID no boundary. Antes de chegar aqui, o Fastify
  // rejeita strings não-UUID com 400 — evita 500 + vazamento de erro do Postgres.
  app.get<{ Params: { id: string } }>(
    '/:id',
    {
      schema: {
        params: {
          type: 'object',
          required: ['id'],
          properties: {
            id: { type: 'string', pattern: UUID_RE },
          },
        },
      },
    },
    async (request, reply) => {
      const review = await findReviewById(request.params.id);

      if (!review) {
        return reply.code(404).send({
          error: 'not_found',
          message: 'Avaliação não encontrada.',
        });
      }

      return review;
    },
  );
};

export default reviewsRoutes;
