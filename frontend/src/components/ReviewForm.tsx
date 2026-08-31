import { useState } from 'react';
import type { CreateReviewInput } from '../types.ts';
import { createReview } from '../api.ts';

interface Props {
  onCreated: () => void;
}

interface FieldErrors {
  external_id?: string;
  company_id?: string;
  rating?: string;
  comment?: string;
}

const MIN_EXTERNAL_ID = 3;
const MIN_COMPANY_ID = 2;
const MIN_COMMENT = 10;
const MAX_COMMENT = 1000;

function validate(input: CreateReviewInput): FieldErrors {
  const errors: FieldErrors = {};

  if (input.external_id.length < MIN_EXTERNAL_ID) {
    errors.external_id = `Mínimo de ${MIN_EXTERNAL_ID} caracteres.`;
  }

  if (input.company_id.length < MIN_COMPANY_ID) {
    errors.company_id = `Mínimo de ${MIN_COMPANY_ID} caracteres.`;
  }

  if (input.rating < 1 || input.rating > 5) {
    errors.rating = 'Selecione uma nota entre 1 e 5.';
  }

  if (input.comment.length < MIN_COMMENT) {
    errors.comment = `Mínimo de ${MIN_COMMENT} caracteres (faltam ${
      MIN_COMMENT - input.comment.length
    }).`;
  } else if (input.comment.length > MAX_COMMENT) {
    errors.comment = `Máximo de ${MAX_COMMENT} caracteres (excedeu ${
      input.comment.length - MAX_COMMENT
    }).`;
  }

  return errors;
}

export function ReviewForm({ onCreated }: Props) {
  const [externalId, setExternalId] = useState('');
  const [companyId, setCompanyId] = useState('');
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [feedback, setFeedback] = useState<
    { type: 'success' | 'error'; message: string } | null
  >(null);
  const [loading, setLoading] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    // Valida no cliente antes de ir à rede — feedback imediato.
    const input: CreateReviewInput = {
      external_id: externalId.trim(),
      company_id: companyId.trim(),
      rating,
      comment: comment.trim(),
    };

    const errors = validate(input);
    setFieldErrors(errors);

    if (Object.keys(errors).length > 0) {
      // Tem erros de validação — nem envia.
      return;
    }

    setLoading(true);
    setFeedback(null);

    try {
      const { data, created } = await createReview(input);

      setFeedback({
        type: 'success',
        message: created
          ? `Avaliação criada! ID: ${data.id.slice(0, 8)}… — status: ${data.status}`
          : `Avaliação já existia (idempotente). Status: ${data.status}`,
      });

      setExternalId('');
      setCompanyId('');
      setRating(5);
      setComment('');
      setFieldErrors({});
      onCreated();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro inesperado.',
      });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="card">
      <h2 className="card-title">Nova Avaliação</h2>
      <p className="card-subtitle">
        POST /reviews — responde sem aguardar a análise.
      </p>

      <form onSubmit={handleSubmit} className="form">
        <label className="form-field">
          <span>Identificador externo *</span>
          <input
            type="text"
            value={externalId}
            onChange={(e) => {
              setExternalId(e.target.value);
              if (fieldErrors.external_id) {
                setFieldErrors((prev) => ({ ...prev, external_id: undefined }));
              }
            }}
            placeholder="ex: review-order-123"
            required
          />
          <small className="form-help">
            Serve como chave de idempotência: reenviar o mesmo valor não
            cria nem reprocessa nada.
          </small>
          {fieldErrors.external_id && (
            <small className="field-error">{fieldErrors.external_id}</small>
          )}
        </label>

        <label className="form-field">
          <span>Empresa *</span>
          <input
            type="text"
            value={companyId}
            onChange={(e) => {
              setCompanyId(e.target.value);
              if (fieldErrors.company_id) {
                setFieldErrors((prev) => ({ ...prev, company_id: undefined }));
              }
            }}
            placeholder="ex: company-456"
            required
          />
          <small className="form-help">
            Identificador da empresa avaliada. Agrupa avaliações por
            estabelecimento.
          </small>
          {fieldErrors.company_id && (
            <small className="field-error">{fieldErrors.company_id}</small>
          )}
        </label>

        <label className="form-field">
          <span>Nota *</span>
          <div className="star-row">
            {[1, 2, 3, 4, 5].map((star) => (
              <button
                key={star}
                type="button"
                className={star <= rating ? 'star star-active' : 'star'}
                onClick={() => setRating(star)}
                aria-label={`${star} estrela${star > 1 ? 's' : ''}`}
              >
                ★
              </button>
            ))}
          </div>
          <small className="form-help">
            1 = péssimo · 5 = excelente
          </small>
          {fieldErrors.rating && (
            <small className="field-error">{fieldErrors.rating}</small>
          )}
        </label>

        <label className="form-field">
          <span>Comentário *</span>
          <textarea
            value={comment}
            onChange={(e) => {
              setComment(e.target.value);
              if (fieldErrors.comment) {
                setFieldErrors((prev) => ({ ...prev, comment: undefined }));
              }
            }}
            placeholder="O pedido demorou muito e chegou frio…"
            rows={3}
            required
          />
          <small className="form-help">
            Texto livre do cliente. A análise extrai sentimento, categoria
            e palavras-chave.
          </small>
          {fieldErrors.comment && (
            <small className="field-error">{fieldErrors.comment}</small>
          )}
          <small className="char-counter">
            {comment.length}/{MAX_COMMENT}
          </small>
        </label>

        <button type="submit" className="btn-submit" disabled={loading}>
          {loading && <span className="spinner" />}
          {loading ? 'Enviando…' : 'Enviar Avaliação'}
        </button>

        {feedback && (
          <p
            className={
              feedback.type === 'success' ? 'feedback-ok' : 'feedback-err'
            }
          >
            {feedback.message}
          </p>
        )}
      </form>
    </div>
  );
}