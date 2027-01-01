-- +goose Up
CREATE TABLE expense_payment_parts (
  expense_id uuid NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
  part_order integer NOT NULL CHECK (part_order BETWEEN 1 AND 64),
  participant_id uuid REFERENCES trip_participants(id) ON DELETE SET NULL,
  participant_snapshot_id uuid NOT NULL,
  display_name text NOT NULL,
  payment_method text NOT NULL CHECK (payment_method IN ('cash','card','pay')),
  wallet_source text CHECK (wallet_source IS NULL OR (wallet_source = 'personal' AND payment_method = 'cash')),
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  PRIMARY KEY (expense_id, part_order)
);

-- +goose Down
DROP TABLE expense_payment_parts;
