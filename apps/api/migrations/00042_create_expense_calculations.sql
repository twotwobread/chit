-- +goose Up
-- Private, opaque calculation input saved by the expense author. It is never
-- read by settlement arithmetic and is only returned to owner_user_id.
CREATE TABLE expense_calculations (
  expense_id uuid PRIMARY KEY REFERENCES expenses(id) ON DELETE CASCADE,
  owner_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  calculation text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT expense_calculations_length_check CHECK (char_length(calculation) BETWEEN 1 AND 24000)
);

CREATE INDEX expense_calculations_owner_idx ON expense_calculations (owner_user_id);

-- +goose Down
DROP TABLE IF EXISTS expense_calculations;
