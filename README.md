# Falaê! - Sistema de Avaliações com Processamento Assíncrono

Aplicação full-stack que recebe avaliações de clientes, persiste em PostgreSQL e processa de forma assíncrona com retry e backoff exponencial. O objetivo central é continuar operando quando a API de análise estiver lenta, instável ou indisponível. 

## Como Executar

Pré-requisitos: Docker com plugin Compose V2. Para rodar os testes fora do container, Node 24+. 

```
docker compose up --build
```
Sobe cinco serviços no Docker Compose, orquestrados com healthchecks e dependências:

| **Serviço**         | **Tecnologia**       | **Porta** | **Função**                           |
|---------------------|----------------------|-----------|--------------------------------------|
| `frontend`          | React 19 + Vite 6    | 5173      | Interface do usuário                 |
| `api`               | Fastify + TypeScript | 3000      | API REST (cadastro e consulta)       |
| `worker`            | Node 24 + TypeScript | -         | Consumidor da fila (loop de polling) |
| `postgres`          | PostgreSQL 17 Alpine | 5432      | Banco relacional e fila operacional  |
| `mock-analysis-api` | Node (fornecido)     | 4000      | API fake de análise de sentimento    |

### URL da Interface 

Abra **http://localhost:5173** no navegador. 

*A API fica em http://localhost:3000 e o mock em http://localhost:4000.*

## Arquitetura e Decisões Técnicas 

                ┌─────────────┐
                │  Frontend   │  React 19 + Vite (porta 5173)
                │  localhost  │
                └──────┬──────┘
                       │ HTTP (CORS)
                ┌──────▼──────┐
                │     API     │  Fastify (porta 3000)
                │  localhost  │  POST/GET /reviews
                └──────┬──────┘
                       │ pg
                ┌──────▼──────┐
                │  PostgreSQL │  17-alpine (porta 5432)
                │   (falae)   │  banco + fila
                └──────▲──────┘
                       │ polling (SKIP LOCKED)
                ┌──────┴──────┐
                │   Worker    │  Node 24 (loop infinito)
                └──────┬──────┘
                       │ HTTP
                ┌──────▼──────┐
                │   Mock API  │  API fake de análise (porta 4000)
                │  localhost  │  POST /v1/analyze
                └─────────────┘

### Stack 
- Frontend: React 19, Vite 6, TypeScript;
- API: Fastify 5, TypeScript;
- Worker: Node 24, TypeScript rodando direto, sem etapa de build;
- Banco: PostgreSQL 17;
- Orquestração: Docker Compose.

### Fila no Postgres

Em vez de adicionar Redis e BullMQ, usei o Postgres como fila com `SELECT ... FOR UPDATE SKIP LOCKED`, para o escopo do desafio é ideal por gerar menos serviços no Compose, menos peças para manter, e o retry e o backoff ficam no código. 

Como a inserção da review e o agendamento do job acontencem na mesma transação, não existe a janela entre "salvei a avaliação mas não publiquei o job". Esse caso, que o enunciado lista como extra, deixa de existir no desenho. 

BullMQ seria a evolução natural para volumer maior, com DLQ e observabilidade prontas. 

### Idempotência 
- `external_id` é UNIQUE, e é a identidade de negócio. Requisições repetidas com o mesmo `external_id` retornam o registro existente em vez de criar um novo;
- `idempotency_key` é uma coluna nullable, guardada só para auditoria. Sem unique, sem verificação cruzada, sem regra ambígua. A deduplicação depende apenas do `external_id`.

### Máquina de Estados

| **Estado**   | **Quando acontece**                                |
|--------------|----------------------------------------------------|  
| pending      | acabou de ser criada, esperando o worker           |
| processing   | worker pegou da fila e está chamando o mock        |
| retry_waiting| falha temporária, volta para a fila após o backoff |
| completed    | análise gravada com sucesso                        |
| failed       | esgotou as 5 tentativas                            |

> `retry_waiting` não está no enunciado, mas ajuda a separar "esperando a primeira tentativa" de "esperando o backoff de uma tentativa que falhou". Faz a tela comunicar melhor o que está acontecendo. 

### Retry e Backoff

Configuração padrão:

- Tentativas máximas: 5;
- Backoff base de 2s, dobra a cada tentativa, teto de 60s;
- Retentável: timeout, erro de rede, 429, 500, 503;
- Não retentável: 400, 404, JSON inválido.

Quando o 429 vem com o cabeçalho `Retry-After`, o worker respeita esse valor em vez do backoff exponencial.

### Mapeamento do Payload

O contrato do mock usa `text` e `review_id`. O worker mapeia `comment` para `text` e `external_id` para `review_id` antes de chamar `/v1/analyze`.

### Interface

Uma página só, com polling a cada 3s e badges para os quatro status do enunciado (pendente, processando, concluído, falha) mais o estado de retry. A paleta da marca vive em variáveis CSS: teal #0288A1 como cor estrutural e laranja #E68200 como cor de ação. Os estados de carregamento, lista vazia e erro de comunicação estão tratados de forma explícita, como o enunciado pede.

A escolha por polling em vez de SSE ou WebSocket foi por simplicidade. SSE seria a próxima evolução, para reduzir latência e carga no banco.

## Testes

32 testes no worker, usando `node:test`. Cobrem:

- `analyzeReview`: caminho feliz, erros transitórios (timeout, 429 com e sem Retry-After, 503, 500, erro de rede), erros permanentes (400, 404, JSON inválido), cabeçalhos de teste;
- `calculateBackoff`: exponencial puro, respeito ao Retry-After, teto de 60s;
- `queue` (integração com Postgres real): claim de pending, fila vazia, respeito ao `next_run_at`, complete, schedule retry, fail.

Para rodar dentro do container: 
```
docker compose exec -T worker node --test test/**/*.test.ts
```

Ou fora do container, na pasta `worker/`:
```
npm test
```

> O mock fornecido pelo desafio tem testes próprios, que não entram nesta contagem por não serem parte da entrega.

## Reproduzir o Cenário de Retry

Para ver o worker retentar e falhar de forma determinística:
```
docker compose down
MOCK_SCENARIO=server-error docker compose up --build -d
```

Crie uma avaliação pela tela. O worker vai bater 5 vezes no 503, com backoff exponencial entre cada tentativa, e marcar como `failed` ao final. Para confirmar no banco:
```
docker compose exec -T postgres psql -U falae -d falae -c \
  "SELECT external_id, status, attempts, last_error FROM reviews ORDER BY created_at DESC LIMIT 5;"
```

## Limitações

- Sem DLQ: reviews em `failed` ficam paradas, sem reprocessamento automático. Reentrar na fila exigiria um endpoint de reprocesso (listado em próximos passos);
- Sem observabilidade estruturada: os logs são `console.log`, sem métricas nem tracing;
- Sem reaper de locks: se o worker morrer no meio de um `processing`, a review fica travada até intervenção manual;
- Sem filtros nem busca na listagem;
- Sem testes de API e de frontend: priorizei os testes no worker, onde está a lógica crítica (retry, classificação de erros, fila).

## Próximos Passos

- Endpoint `POST /reviews/:id/reprocess` para reenfileirar reviews em failed;
- Reaper que devolve `processing` sem `locked_at` recente para pending;
- SSE no lugar de polling, para atualização em tempo real sem custo de banco;
- Logs estruturados com pino e métricas com Prometheus;
- Testes de API e de integração ponta a ponta (frontend cria, worker processa, tela mostra).

## IA, Documentação e Busca

A IA (GLM 5.2) entrou como ferramenta de produtividade, no papel de um copiloto de código. O uso principal foi comprimir trabalho repetitivo como criação da estrutura de pastas e dos package.json, Dockerfiles de cada serviço, configuração do Vite, etc. Em um desafio estimado em 4 a 6 horas, isso liberou tempo para focar no que o enunciado valorizou, como arquitetura de filas, tratamento de falhas, idempotência e clareza da interface. 

A documentação consultada foi além do README.md do desafio, documentação do Fastify e do `pg`, e o código do próprio mock para entender o contrato de `/v1/analyze`. Também foram realizadas buscas pontuais afim de confirmar detalhes de sintaxe e comportamento do cabeçalho `Retry-After`. 

Todas as decições de arquitetura e todo o código final passaram por revisão manual. 