import { config } from './config.ts';
import { claimNextReview, completeReview, failReview, scheduleRetry } from './queue.ts';
import { analyzeReview, AnalyzeError } from './analyze-client.ts';

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/**
 * Calcula o delay de backoff exponencial.
 *
 * - Se a API forneceu Retry-After (429), usa ele (limitado ao teto).
 * - Senão, exponencial: base * 2^(attempts-1), limitado ao teto.
 *
 *   attempts=1 → base * 2^0 = base        (ex: 2s)
 *   attempts=2 → base * 2^1 = 2 * base    (ex: 4s)
 *   attempts=3 → base * 2^2 = 4 * base    (ex: 8s)
 *   ...limitado a backoffMaxMs             (ex: 60s)
 */
function calculateBackoff(attempts: number, retryAfterMs?: number): number {
  if (retryAfterMs) {
    return Math.min(retryAfterMs, config.backoffMaxMs);
  }
  const delay = config.backoffBaseMs * Math.pow(2, attempts - 1);
  return Math.min(delay, config.backoffMaxMs);
}

/**
 * Processa um único review: chama a análise e grava o resultado.
 * Retorna true se processou algo, false se a fila estava vazia.
 */
async function processOne(): Promise<boolean> {
  const review = await claimNextReview(config.workerId);
  if (!review) {
    return false;
  }

  console.log(
    `[${config.workerId}] Processando review ${review.external_id} (tentativa ${review.attempts})`,
  );

  try {
    const result = await analyzeReview({
      externalId: review.external_id,
      companyId: review.company_id,
      rating: review.rating,
      comment: review.comment,
    });

    await completeReview(review.id, result.analysis);
    console.log(
      `[${config.workerId}] Concluída review ${review.external_id} — ` +
        `sentimento: ${result.analysis.sentiment}, categoria: ${result.analysis.category}`,
    );
  } catch (err) {
    if (err instanceof AnalyzeError) {
      const exhausted = review.attempts >= config.maxAttempts;

      if (!err.retryable || exhausted) {
        const reason = exhausted
          ? `tentativas esgotadas (${review.attempts}/${config.maxAttempts})`
          : 'erro não-transiente';
        await failReview(review.id, `${reason}: ${err.message}`);
        console.error(
          `[${config.workerId}] Falhou review ${review.external_id} — ${reason}: ${err.message}`,
        );
      } else {
        const delay = calculateBackoff(review.attempts, err.retryAfterMs);
        const nextRunAt = new Date(Date.now() + delay);
        await scheduleRetry(review.id, err.message, nextRunAt);
        console.warn(
          `[${config.workerId}] Retry agendado review ${review.external_id} ` +
            `em ${delay}ms (tentativa ${review.attempts}/${config.maxAttempts}): ${err.message}`,
        );
      }
    } else {
      // Erro inesperado (não classificado pelo cliente). Trata como
      // transiente por segurança — é melhor tentar de novo do que
      // falhar permanentemente algo que poderia se recuperar.
      const message = err instanceof Error ? err.message : String(err);
      const exhausted = review.attempts >= config.maxAttempts;
      if (exhausted) {
        await failReview(review.id, `erro inesperado: ${message}`);
        console.error(
          `[${config.workerId}] Falhou review ${review.external_id} — erro inesperado: ${message}`,
        );
      } else {
        const delay = calculateBackoff(review.attempts);
        const nextRunAt = new Date(Date.now() + delay);
        await scheduleRetry(review.id, `erro inesperado: ${message}`, nextRunAt);
        console.warn(
          `[${config.workerId}] Retry agendado review ${review.external_id} ` +
            `em ${delay}ms — erro inesperado: ${message}`,
        );
      }
    }
  }

  return true;
}

/**
 * Loop principal: processa continuamente.
 *
 * Se há trabalho, processa imediatamente o próximo (drena a fila rápido,
 * sem esperar o intervalo de polling entre items).
 * Se a fila está vazia, espera pollIntervalMs antes de checar de novo.
 *
 * O try/catch externo protege o loop: se o banco cair no meio de uma
 * iteração, o worker loga e espera — não crasha. Quando o banco volta,
 * ele se recupera sozinho.
 */
async function main(): Promise<void> {
  console.log(
    `[${config.workerId}] Worker iniciado. Polling a cada ${config.pollIntervalMs}ms.`,
  );

  // eslint-disable-next-line no-constant-condition
  while (true) {
    try {
      const hadWork = await processOne();
      if (!hadWork) {
        await sleep(config.pollIntervalMs);
      }
    } catch (err) {
      console.error(
        `[${config.workerId}] Erro no loop: ${err instanceof Error ? err.message : err}`,
      );
      await sleep(config.pollIntervalMs);
    }
  }
}

main().catch((err) => {
  console.error('Erro fatal no worker:', err);
  process.exit(1);
});