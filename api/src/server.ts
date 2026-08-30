import Fastify from 'fastify';
import { config } from './config.ts';
import { runMigrations } from './migrate.ts';
import { healthRoutes } from './routes/health.ts';

const app = Fastify({
  logger: true,
});

app.register(healthRoutes);

async function start() {
  try {
    console.log('Rodando migrations...');
    await runMigrations();
    console.log('Migrations concluídas.');

    await app.listen({ port: config.port, host: '0.0.0.0' });
    console.log(`API rodando na porta ${config.port}`);
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
}

start();
