-- +goose Up
ALTER TABLE trips
  DROP CONSTRAINT trips_default_currency_check,
  ADD CONSTRAINT trips_default_currency_check CHECK (default_currency IN ('KRW', 'JPY', 'USD', 'EUR', 'THB', 'TWD', 'VND', 'PHP', 'SGD', 'HKD', 'CNY', 'GBP', 'AUD', 'CAD'));

ALTER TABLE expenses
  DROP CONSTRAINT expenses_currency_check,
  ADD CONSTRAINT expenses_currency_check CHECK (currency IN ('KRW', 'JPY', 'USD', 'EUR', 'THB', 'TWD', 'VND', 'PHP', 'SGD', 'HKD', 'CNY', 'GBP', 'AUD', 'CAD'));

ALTER TABLE events
  DROP CONSTRAINT events_default_currency_check,
  ADD CONSTRAINT events_default_currency_check CHECK (default_currency IN ('KRW', 'JPY', 'USD', 'EUR', 'THB', 'TWD', 'VND', 'PHP', 'SGD', 'HKD', 'CNY', 'GBP', 'AUD', 'CAD'));

ALTER TABLE wallet_transactions
  DROP CONSTRAINT wallet_transactions_currency_check,
  ADD CONSTRAINT wallet_transactions_currency_check CHECK (currency IN ('KRW', 'JPY', 'USD', 'EUR', 'THB', 'TWD', 'VND', 'PHP', 'SGD', 'HKD', 'CNY', 'GBP', 'AUD', 'CAD'));

-- +goose Down
ALTER TABLE trips
  DROP CONSTRAINT trips_default_currency_check,
  ADD CONSTRAINT trips_default_currency_check CHECK (default_currency IN ('KRW', 'JPY', 'USD', 'EUR'));

ALTER TABLE expenses
  DROP CONSTRAINT expenses_currency_check,
  ADD CONSTRAINT expenses_currency_check CHECK (currency IN ('KRW', 'JPY', 'USD', 'EUR'));

ALTER TABLE events
  DROP CONSTRAINT events_default_currency_check,
  ADD CONSTRAINT events_default_currency_check CHECK (default_currency IN ('KRW', 'JPY', 'USD', 'EUR'));

ALTER TABLE wallet_transactions
  DROP CONSTRAINT wallet_transactions_currency_check,
  ADD CONSTRAINT wallet_transactions_currency_check CHECK (currency IN ('KRW', 'JPY', 'USD', 'EUR'));
