FROM node:24.19.0-alpine

WORKDIR /app/frontend

# Instala dependências (inclui devDependencies — Vite, TypeScript, etc.)
COPY frontend/package.json frontend/package-lock.json ./
RUN npm install

# Copia o código-fonte
COPY frontend/tsconfig.json frontend/vite.config.ts frontend/index.html ./
COPY frontend/src ./src

# O Vite dev server roda na porta 5173
EXPOSE 5173

# --host 0.0.0.0 é obrigatório para acessível fora do container
CMD ["npm", "run", "dev"]
