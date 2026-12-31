-- +goose Up
ALTER TABLE expenses
  ADD COLUMN payment_method text CHECK (payment_method IN ('cash','card','pay')),
  ADD COLUMN wallet_source text CHECK (wallet_source IN ('personal','fund')),
  ADD CHECK (wallet_source IS NULL OR (trip_id IS NOT NULL AND payment_method IS NOT DISTINCT FROM 'cash'));

CREATE TABLE wallet_transactions (
  trip_id uuid NOT NULL REFERENCES trips ON DELETE CASCADE,
  actor uuid NOT NULL REFERENCES users,
  request_id text NOT NULL CHECK (length(request_id) BETWEEN 1 AND 128),
  kind text NOT NULL CHECK (kind IN ('deposit','transfer','adjust')),
  wallet_source text NOT NULL CHECK (wallet_source IN ('personal','fund')),
  currency text NOT NULL CHECK (currency IN ('KRW','JPY','USD','EUR')),
  amount_minor bigint NOT NULL,
  PRIMARY KEY (trip_id, actor, request_id),
  CHECK ((kind = 'adjust' AND wallet_source = 'fund' AND amount_minor <> 0)
    OR (kind = 'deposit' AND amount_minor > 0)
    OR (kind = 'transfer' AND wallet_source = 'personal' AND amount_minor > 0))
);

CREATE TABLE wallet_expense_requests (
  trip_id uuid NOT NULL REFERENCES trips ON DELETE CASCADE,
  actor uuid NOT NULL REFERENCES users,
  request_id text NOT NULL,
  payload jsonb NOT NULL,
  response jsonb,
  PRIMARY KEY (trip_id, actor, request_id)
);

-- +goose Down
DROP TABLE wallet_expense_requests, wallet_transactions;
ALTER TABLE expenses DROP COLUMN wallet_source, DROP COLUMN payment_method;
