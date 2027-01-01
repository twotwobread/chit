-- +goose Up
CREATE TABLE receipt_draft_operations (
  trip_id uuid NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  operation_key text NOT NULL CHECK (length(operation_key) BETWEEN 1 AND 128),
  fingerprint bytea NOT NULL,
  attempt_id uuid NOT NULL,
  retry_after timestamptz NOT NULL,
  completed boolean NOT NULL DEFAULT false,
  draft_id uuid REFERENCES expense_receipt_drafts(id) ON DELETE SET NULL,
  PRIMARY KEY (trip_id, user_id, operation_key)
);

-- +goose Down
DROP TABLE receipt_draft_operations;
