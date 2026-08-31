import { useState, useEffect, useCallback } from 'react';
import type { ReviewSummary, ReviewDetail } from '../types.ts';
import { listReviews, getReview } from '../api.ts';
import { StatusBadge } from './StatusBadge.tsx';

export function ReviewList({ refreshKey }: { refreshKey: number }) {
  const [reviews, setReviews] = useState<ReviewSummary[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ReviewDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fetchList = useCallback(async () => {
    try {
      const result = await listReviews();
      setReviews(result.data);
      setLastUpdated(new Date());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar.');
    } finally {
      setLoading(false);
    }
  }, []);

  // Polling a cada 3s — mostra a transição de status em tempo real.
  // refreshKey força um refresh imediato quando uma nova review é criada.
  useEffect(() => {
    fetchList();
    const interval = setInterval(fetchList, 3000);
    return () => clearInterval(interval);
  }, [fetchList, refreshKey]);

  async function handleExpand(id: string) {
    if (expandedId === id) {
      setExpandedId(null);
      setDetail(null);
      return;
    }
    setExpandedId(id);
    setDetail(null);
    setLoadingDetail(true);
    try {
      const d = await getReview(id);
      setDetail(d);
    } catch {
      setDetail(null);
    } finally {
      setLoadingDetail(false);
    }
  }

  // Carga inicial — skeleton enquanto não temos dados.
  if (loading && reviews.length === 0) {
    return (
      <div className="card">
        <div className="list-header">
          <h2 className="card-title">Avaliações</h2>
        </div>
        <div className="skeleton skeleton-row" />
        <div className="skeleton skeleton-row" />
        <div className="skeleton skeleton-row" />
        <div className="skeleton skeleton-row" />
      </div>
    );
  }

  // Erro sem dados — estado de erro de comunicação (com retry manual).
  if (error && reviews.length === 0) {
    return (
      <div className="card">
        <div className="list-header">
          <h2 className="card-title">Avaliações</h2>
          <button className="btn-refresh" onClick={fetchList}>
            ↻ Atualizar
          </button>
        </div>
        <div className="list-error">
          Não foi possível carregar as avaliações: {error}
        </div>
      </div>
    );
  }

  return (
    <div className="card">
      <div className="list-header">
        <h2 className="card-title">Avaliações</h2>
        <button className="btn-refresh" onClick={fetchList}>
          ↻ Atualizar
        </button>
      </div>
      <p className="card-subtitle">
        GET /reviews · atualização automática a cada 3s
        {lastUpdated &&
          ` · atualizado ${lastUpdated.toLocaleTimeString('pt-BR')}`}
      </p>

      {/* Erro com dados já em tela — banner discreto, polling continua tentando */}
      {error && (
        <div className="list-error">
          Falha na última atualização: {error}. Tentando novamente…
        </div>
      )}

      {reviews.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-icon">🗂️</div>
          <p className="empty-state-title">Nenhuma avaliação ainda</p>
          <p className="empty-state-text">
            Envie a primeira avaliação no formulário ao lado para ver o fluxo
            completo — pendente, processando e concluído.
          </p>
        </div>
      ) : (
        <ul className="review-list">
          {reviews.map((review) => (
            <li key={review.id}>
              <button
                className="review-row"
                onClick={() => handleExpand(review.id)}
              >
                <div className="review-row-left">
                  <span className="review-id">{review.external_id}</span>
                  <span className="review-stars">
                    {'★'.repeat(review.rating)}
                    {'☆'.repeat(5 - review.rating)}
                  </span>
                </div>
                <div className="review-row-right">
                  <span className="review-date">
                    {new Date(review.created_at).toLocaleString('pt-BR', {
                      day: '2-digit',
                      month: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                  <StatusBadge status={review.status} />
                  <span className="chevron">
                    {expandedId === review.id ? '▼' : '▶'}
                  </span>
                </div>
              </button>

              {expandedId === review.id && (
                <div className="review-detail">
                  {loadingDetail ? (
                    <p className="loading-text">
                      <span className="spinner spinner-dark" />
                      Carregando detalhe…
                    </p>
                  ) : detail ? (
                    <>
                      <div className="detail-grid">
                        <dt>Empresa</dt>
                        <dd>{detail.company_id}</dd>
                        <dt>Tentativas</dt>
                        <dd>
                          {detail.attempts}
                          {detail.status !== 'completed' &&
                          detail.status !== 'failed'
                            ? ' (máx: 5)'
                            : ''}
                        </dd>
                        {detail.processed_at && (
                          <>
                            <dt>Processado em</dt>
                            <dd>
                              {new Date(detail.processed_at).toLocaleString(
                                'pt-BR',
                              )}
                            </dd>
                          </>
                        )}
                      </div>

                      <p className="detail-comment">"{detail.comment}"</p>

                      {detail.last_error && (
                        <div className="error-box">
                          <strong>Último erro:</strong> {detail.last_error}
                        </div>
                      )}

                      {detail.analysis && (
                        <div className="analysis-box">
                          <h4>Análise</h4>
                          <div className="analysis-tags">
                            <span
                              className="tag tag-sentiment"
                              data-sentiment={detail.analysis.sentiment}
                            >
                              {detail.analysis.sentiment}
                            </span>
                            <span className="tag tag-category">
                              {detail.analysis.category}
                            </span>
                            <span className="tag tag-confidence">
                              Confiança:{' '}
                              {(detail.analysis.confidence * 100).toFixed(0)}%
                            </span>
                          </div>
                          {detail.analysis.matched_keywords.length > 0 && (
                            <div className="keywords">
                              <span className="keywords-label">
                                Palavras-chave:
                              </span>
                              {detail.analysis.matched_keywords.map((kw) => (
                                <span key={kw} className="keyword">
                                  {kw}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  ) : (
                    <p className="error-box">
                      Erro ao carregar o detalhe desta avaliação.
                    </p>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}