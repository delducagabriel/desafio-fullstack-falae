FROM node:24.19.0-alpine

WORKDIR /app/worker

COPY worker/package.json worker/package-lock.json ./
RUN npm ci --omit=dev

COPY worker/tsconfig.json ./
COPY worker/src ./src

CMD ["node", "src/worker.ts"]