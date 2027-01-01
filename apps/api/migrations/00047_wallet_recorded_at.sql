-- +goose Up
ALTER TABLE wallet_transactions ADD COLUMN recorded_at timestamptz;
ALTER TABLE wallet_transactions ALTER COLUMN recorded_at SET DEFAULT now();

-- +goose Down
ALTER TABLE wallet_transactions DROP COLUMN recorded_at;
