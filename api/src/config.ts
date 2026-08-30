import { env } from 'node:process';

export const config = {
  port: Number(env.PORT ?? 3000),
  postgres: {
    host: env.POSTGRES_HOST ?? 'localhost',
    port: Number(env.POSTGRES_PORT ?? 5432),
    user: env.POSTGRES_USER ?? 'falae',
    password: env.POSTGRES_PASSWORD ?? 'falae',
    database: env.POSTGRES_DB ?? 'falae',
  },
} as const;
