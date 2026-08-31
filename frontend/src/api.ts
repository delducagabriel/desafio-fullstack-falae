import type {
  CreateReviewInput,
  CreateReviewResponse,
  PaginatedResponse,
  ReviewDetail,
} from './types.ts';

// URL da API. No navegador, localhost:3000 funciona porque o Docker
// mapeia a porta da API para o host. Configurável via Vite env var.
const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3000';

/**
 * Traduz qualquer erro de rede/HTTP em uma mensagem acionável
 * para o usuário final, em português. O detalhe técnico original
 * vai para console.error (depuração) sem chegar à tela.
 *
 * Fronteira de tradução: nenhuma mensagem do navegador (ex:
 * "Failed to fetch") ou status HTTP cru chega ao usuário.
 */
function translateError(err: unknown, context: string): Error {
  // TypeError — o fetch não alcançou o servidor (API fora, rede, CORS).
  // Esta é a causa do "Failed to fetch" que aparecia cru na tela.
  if (err instanceof TypeError) {
    console.error(`[network] ${context}:`, err);
    return new Error(
      'Não foi possível conectar ao servidor. Verifique se a API está em execução.',
    );
  }

  // Timeout (AbortController) — a API não respondeu a tempo.
  if (err instanceof DOMException && err.name === 'TimeoutError') {
    console.error(`[timeout] ${context}:`, err);
    return new Error(
      'O servidor demorou demais para responder. Tente novamente.',
    );
  }

  // AbortError lançado pelo nosso AbortController manual.
  if (err instanceof DOMException && err.name === 'AbortError') {
    console.error(`[abort] ${context}:`, err);
    return new Error(
      'O servidor demorou demais para responder. Tente novamente.',
    );
  }

  // Erro já traduzido por nós (passa direto, sem retraduzir).
  if (err instanceof Error && err.message.startsWith('Não foi possível')) {
    return err;
  }

  // Fallback — qualquer outra coisa.
  console.error(`[unknown] ${context}:`, err);
  return new Error('Algo deu errado. Tente novamente.');
}

/**
 * Classifica uma Response HTTP e lança um Error traduzido se for erro.
 * - 4xx: mostra a mensagem da própria API (já é significativa).
 * - 5xx: mensagem genérica de servidor, sem o código.
 */
async function ensureOk(
  response: Response,
  context: string,
): Promise<void> {
  if (response.ok) return;

  // 4xx — erro do cliente. A API explica o que houve.
  if (response.status >= 400 && response.status < 500) {
    const body = await response.json().catch(() => ({}));
    const message =
      (body as { message?: string; error?: string }).message ??
      (body as { error?: string }).error ??
      'Dados inválidos.';
    throw new Error(message);
  }

  // 5xx — erro do servidor. Mensagem genérica, sem vazar o código.
  console.error(`[server] ${context}: HTTP ${response.status}`);
  throw new Error(
    'O servidor teve um problema temporário. Tente novamente em instantes.',
  );
}

/**
 * Cria uma nova avaliação.
 *
 * Envia o header Idempotency-Key com o mesmo valor do external_id —
 * a API usa external_id para deduplicação, e o header fica registrado
 * como metadado de auditoria (idempotency_key no banco).
 *
 * Retorna { created: true } se 202 (novo), { created: false } se 200
 * (idempotente — já existia). Em erro, lança com mensagem útil.
 */
export async function createReview(
  input: CreateReviewInput,
): Promise<{ data: CreateReviewResponse; created: boolean }> {
  try {
    const response = await fetch(`${API_URL}/reviews`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': input.external_id,
      },
      body: JSON.stringify(input),
    });

    if (response.status === 202 || response.status === 200) {
      const data = (await response.json()) as CreateReviewResponse;
      return { data, created: response.status === 202 };
    }

    // 400/409/422 — deixa o ensureOk extrair a mensagem da API.
    await ensureOk(response, 'createReview');
    // Chegou aqui sem throw? Status inesperado — traduz.
    throw new Error(`Resposta inesperada (HTTP ${response.status}).`);
  } catch (err) {
    throw translateError(err, 'createReview');
  }
}

/**
 * Lista avaliações com paginação.
 */
export async function listReviews(
  limit = 50,
  offset = 0,
): Promise<PaginatedResponse> {
  try {
    const response = await fetch(
      `${API_URL}/reviews?limit=${limit}&offset=${offset}`,
    );
    await ensureOk(response, 'listReviews');
    return (await response.json()) as PaginatedResponse;
  } catch (err) {
    throw translateError(err, 'listReviews');
  }
}

/**
 * Busca o detalhe de uma avaliação pelo ID (UUID).
 */
export async function getReview(id: string): Promise<ReviewDetail> {
  try {
    const response = await fetch(`${API_URL}/reviews/${id}`);
    await ensureOk(response, 'getReview');
    return (await response.json()) as ReviewDetail;
  } catch (err) {
    throw translateError(err, 'getReview');
  }
}