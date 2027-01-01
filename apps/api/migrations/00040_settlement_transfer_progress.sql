-- +goose Up
-- A missing row is a pending transfer, including requests closed before this migration.
CREATE TABLE settlement_transfer_progress (
    request_id uuid PRIMARY KEY REFERENCES settlement_requests(id) ON DELETE CASCADE,
    sent_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    confirmed_at timestamptz
);

-- +goose Down
DROP TABLE settlement_transfer_progress;
