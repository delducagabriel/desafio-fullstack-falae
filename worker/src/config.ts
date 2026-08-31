import { env } from 'node:process';
import { hostname } from 'node:os';

export interface Config {
  postgres: {
    host: string;
    port: number;
    user: string;
    password: string;
    database: string;
  };
  analyzeApiUrl: string;
  analyzeTimeoutMs: number;
  pollIntervalMs: number;
  maxAttempts: number;
  backoffBaseMs: number;
  backoffMaxMs: number;
  workerId: string;
  mockScenario: string | undefined;
  clientId: string | undefined;
}

export const config: Config = {
  postgres: {
    host: env.POSTGRES_HOST ?? 'localhost',
    port: Number(env.POSTGRES_PORT ?? 5432),
    user: env.POSTGRES_USER ?? 'falae',
    password: env.POSTGRES_PASSWORD ?? 'falae',
    database: env.POSTGRES_DB ?? 'falae',
  },
  // URL interna do mock-analysis-api (hostname do serviço no Compose)
  analyzeApiUrl: env.ANALYZE_API_URL ?? 'http://mock-analysis-api:4000',
  // Timeout da chamada de análise (ms). O mock tem SLOW_EXTRA_DELAY_MS=2500,
  // então 5000 dá margem pra respostas lentas sem abortar cedo demais.
  analyzeTimeoutMs: Number(env.ANALYZE_TIMEOUT_MS ?? 5000),
  // Intervalo de polling quando a fila está vazia (ms)
  pollIntervalMs: Number(env.POLL_INTERVAL_MS ?? 2000),
  // Máximo de tentativas antes de marcar como failed
  maxAttempts: Number(env.MAX_ATTEMPTS ?? 5),
  // Backoff exponencial: base * 2^(attempts-1), limitado por max
  backoffBaseMs: Number(env.BACKOFF_BASE_MS ?? 2000),
  backoffMaxMs: Number(env.BACKOFF_MAX_MS ?? 60000),
  // Identificador único deste worker (para locked_by). Combina hostname
  // do container com PID — suficiente pra distinguir instâncias
  workerId: `worker-${hostname()}-${process.pid}`,
  // Headers opcionais para a API fake (testes determinísticos)
  // x-mock-scenario: força um cenário (ex: "server-error" → 503 sempre)
  // x-client-id: isola rate limit entre clientes de teste
  mockScenario: env.MOCK_SCENARIO,
  clientId: env.CLIENT_ID,
};