export type ReviewStatus =
  | 'pending'
  | 'processing'
  | 'retry_waiting'
  | 'completed'
  | 'failed';

// Registro completo no banco (espelha o \d reviews).
// Timestamps chegam como Date do driver pg e viram ISO string no JSON.
export interface Review {
  id: string;
  external_id: string;
  idempotency_key: string | null;
  company_id: string;
  rating: number;
  comment: string;
  status: ReviewStatus;
  attempts: number;
  analysis: Record<string, unknown> | null;
  locked_by: string | null;
  locked_at: string | null;
  next_run_at: string | null;
  last_error: string | null;
  created_at: string;
  processed_at: string | null;
}

export interface CreateReviewInput {
  external_id: string;
  company_id: string;
  rating: number;
  comment: string;
  idempotency_key?: string | null;
}

// `created: true` = novo registro (202); `false` = já existia (200, idempotente).
export interface CreateReviewResult {
  review: Review;
  created: boolean;
}

export interface ReviewListItem {
  id: string;
  external_id: string;
  rating: number;
  status: ReviewStatus;
  created_at: string;
}

export interface ReviewListResult {
  data: ReviewListItem[];
  pagination: {
    limit: number;
    offset: number;
    total: number;
  };
}
