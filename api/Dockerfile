FROM node:24.19.0-alpine

WORKDIR /app/api

COPY api/package.json api/package-lock.json* ./
RUN npm ci --omit=dev

COPY api/tsconfig.json ./
COPY api/src ./src
COPY db/migrations /app/db/migrations

EXPOSE 3000

CMD ["node", "src/server.ts"]
