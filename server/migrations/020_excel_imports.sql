-- Excel & Product Management: an optional SKU on products, and one row per uploaded file.
ALTER TABLE products ADD COLUMN sku TEXT;
CREATE UNIQUE INDEX products_sku_uq ON products (sku) WHERE sku IS NOT NULL AND sku <> '';

-- The original file is kept so it can be downloaded again. `summary` is what the preview showed; `errors` holds the rejected rows
-- (capped) for the error report; `undo` is what the apply changed, so the latest import can be rolled back.
CREATE TABLE import_batches (
  id SERIAL PRIMARY KEY,
  file_name TEXT NOT NULL,
  file_data BYTEA NOT NULL,
  uploaded_by INT NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  status TEXT NOT NULL DEFAULT 'preview' CHECK (status IN ('preview', 'applied', 'rolled_back')),
  mapping JSONB NOT NULL DEFAULT '{}',
  summary JSONB NOT NULL DEFAULT '{}',
  errors JSONB NOT NULL DEFAULT '[]',
  undo JSONB,
  applied_by INT REFERENCES users(id),
  applied_at TIMESTAMPTZ
);
CREATE INDEX import_batches_created_idx ON import_batches (created_at DESC);
