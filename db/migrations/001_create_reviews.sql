CREATE TABLE reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  external_id TEXT NOT NULL,
  idempotency_key TEXT,
  company_id TEXT NOT NULL,
  rating INTEGER NOT NULL,
  comment TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  analysis JSONB,
  locked_by TEXT,
  locked_at TIMESTAMPTZ,
  next_run_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at TIMESTAMPTZ
);

ALTER TABLE reviews
  ADD CONSTRAINT reviews_external_id_unique UNIQUE (external_id),
  ADD CONSTRAINT reviews_rating_check CHECK (rating >= 1 AND rating <= 5),
  ADD CONSTRAINT reviews_status_check CHECK (
    status IN ('pending', 'processing', 'retry_waiting', 'completed', 'failed')
  );

CREATE INDEX idx_reviews_status ON reviews (status);
CREATE INDEX idx_reviews_created_at ON reviews (created_at DESC);
CREATE INDEX idx_reviews_next_run ON reviews (next_run_at)
  WHERE status IN ('pending', 'retry_waiting');