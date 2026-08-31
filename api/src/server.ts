import Fastify from 'fastify';
import cors from '@fastify/cors';
import { config } from './config.ts';
import { runMigrations } from './migrate.ts';
import healthRoutes from './routes/health.ts';
import reviewRoutes from './routes/reviews.ts';

const app = Fastify({ logger: true });

app.register(cors, {
  origin: true,
});

// Cada plugin de rota é montado no seu prefixo. Dentro do plugin,
// as rotas são definidas como '/', '/:id' — relativas ao prefixo.
app.register(healthRoutes, { prefix: '/health' });
app.register(reviewRoutes, { prefix: '/reviews' });

async function start(): Promise<void> {
  try {
    console.log('Rodando migrations...');
    await runMigrations();
    console.log('Migrations concluídas.');

    await app.listen({ host: '0.0.0.0', port: config.port });
    console.log(`API rodando na porta ${config.port}`);
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
}

start();
