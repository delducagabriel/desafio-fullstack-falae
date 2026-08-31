// Status possíveis — espelham o CHECK constraint do banco.
export type ReviewStatus =
  | 'pending'
  | 'processing'
  | 'retry_waiting'
  | 'completed'
  | 'failed';

// Item na listagem (GET /reviews) — campos resumidos.
export interface ReviewSummary {
  id: string;
  external_id: string;
  rating: number;
  status: ReviewStatus;
  created_at: string;
}

// Review completo (GET /reviews/:id) — todos os campos.
export interface ReviewDetail extends ReviewSummary {
  idempotency_key: string | null;
  company_id: string;
  comment: string;
  attempts: number;
  analysis: AnalysisResult | null;
  locked_by: string | null;
  locked_at: string | null;
  next_run_at: string | null;
  last_error: string | null;
  processed_at: string | null;
}

// Resultado da análise — espelha o que o mock-analysis-api devolve.
export interface AnalysisResult {
  sentiment: string;
  category: string;
  confidence: number;
  matched_keywords: string[];
}

// Resposta paginada de GET /reviews.
export interface PaginatedResponse {
  data: ReviewSummary[];
  pagination: {
    limit: number;
    offset: number;
    total: number;
  };
}

// Payload de criação — o que enviamos no POST /reviews.
export interface CreateReviewInput {
  external_id: string;
  company_id: string;
  rating: number;
  comment: string;
}

// Resposta de criação — 202 (novo) ou 200 (idempotente).
export interface CreateReviewResponse {
  id: string;
  external_id: string;
  status: ReviewStatus;
}
