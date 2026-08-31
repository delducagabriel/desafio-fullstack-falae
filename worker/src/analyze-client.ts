import { config } from './config.ts';

// Payload que o mock-analysis-api espera.
// O mapeamento é o coração da integração: nosso modelo usa external_id
// e comment; o contrato da API fake usa review_id e text.
interface AnalyzeRequest {
  review_id: string; // ← external_id da review
  company_id: string;
  rating: number;
  text: string; // ← comment da review
}

// Resposta de sucesso do mock.
export interface AnalysisResult {
  request_id: string;
  review_id: string;
  analysis: {
    sentiment: string;
    category: string;
    confidence: number;
    matched_keywords: string[];
  };
  processing_time_ms: number;
  processed_at: string;
}

// Erro classificado — carrega a decisão de retry para o loop.
export class AnalyzeError extends Error {
  readonly retryable: boolean;
  readonly retryAfterMs?: number;

  constructor(message: string, retryable: boolean, retryAfterMs?: number) {
    super(message);
    this.name = 'AnalyzeError';
    this.retryable = retryable;
    this.retryAfterMs = retryAfterMs;
  }
}

/**
 * Chama o mock-analysis-api para analisar uma review.
 *
 * Lança AnalyzeError em qualquer falha, já classificada:
 * - Timeout / erro de rede → retryable (transiente, provavelmente vai passar)
 * - 429 → retryable + retryAfterMs (respeita o Retry-After do header)
 * - 503 / 5xx → retryable (servidor instável, tentar depois)
 * - 4xx (exceto 429) → NÃO retryable (erro permanente, retry não resolve)
 * - JSON inválido no 200 → NÃO retryable (resposta quebrada, problema estrutural)
 */
export async function analyzeReview(input: {
  externalId: string;
  companyId: string;
  rating: number;
  comment: string;
}): Promise<AnalysisResult> {
  const body: AnalyzeRequest = {
    review_id: input.externalId,
    company_id: input.companyId,
    rating: input.rating,
    text: input.comment,
  };

  // Headers: Content-Type sempre; x-mock-scenario e x-client-id só se
  // configurados (teste determinístico / isolamento de rate limit).
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (config.mockScenario) headers['x-mock-scenario'] = config.mockScenario;
  if (config.clientId) headers['x-client-id'] = config.clientId;

  // AbortController = timeout. Se o mock demorar mais que o configurado,
  // o fetch é abortado e vira um AnalyzeError retryable.
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), config.analyzeTimeoutMs);

  let response: Response;
  try {
    response = await fetch(`${config.analyzeApiUrl}/v1/analyze`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (err) {
    // AbortError = nosso timeout disparou; TypeError = rede/DNS caiu.
    if (err instanceof Error && err.name === 'AbortError') {
      throw new AnalyzeError(`Timeout após ${config.analyzeTimeoutMs}ms`, true);
    }
    throw new AnalyzeError(
      `Erro de rede: ${err instanceof Error ? err.message : String(err)}`,
      true,
    );
  } finally {
    clearTimeout(timeout);
  }

  // 429 Too Many Requests — o header Retry-After vem em segundos.
  if (response.status === 429) {
    const retryAfterSec = Number(
      response.headers.get('retry-after') ?? config.backoffBaseMs / 1000,
    );
    throw new AnalyzeError('Rate limited (429)', true, retryAfterSec * 1000);
  }

  // 503 Service Unavailable / 5xx — servidor instável.
  if (response.status >= 500) {
    const text = await response.text().catch(() => '');
    throw new AnalyzeError(
      `Servidor retornou ${response.status}: ${text.slice(0, 200)}`,
      true,
    );
  }

  // 4xx (exceto 429) — erro de cliente/payload. Retry não vai mudar o resultado.
  if (response.status >= 400) {
    const text = await response.text().catch(() => '');
    throw new AnalyzeError(`Erro ${response.status}: ${text.slice(0, 200)}`, false);
  }

  // 200 — parse do resultado.
  let data: AnalysisResult;
  try {
    data = (await response.json()) as AnalysisResult;
  } catch {
    throw new AnalyzeError('Resposta inválida (JSON não parseável)', false);
  }

  return data;
}