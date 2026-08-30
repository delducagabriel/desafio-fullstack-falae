import type { FastifyPluginAsync } from 'fastify';
import { pool } from '../db.ts';

const healthRoutes: FastifyPluginAsync = async (app) => {
  app.get('/', async (_request, reply) => {
    try {
      await pool.query('SELECT 1');
      return reply.code(200).send({
        status: 'ok',
        database: 'connected',
        timestamp: new Date().toISOString(),
      });
    } catch {
      return reply.code(503).send({
        status: 'degraded',
        database: 'disconnected',
        timestamp: new Date().toISOString(),
      });
    }
  });
};

export default healthRoutes;
