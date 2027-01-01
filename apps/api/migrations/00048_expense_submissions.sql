-- +goose Up
ALTER TABLE expenses ADD COLUMN submission_version bigint NOT NULL DEFAULT 1;
-- +goose StatementBegin
CREATE FUNCTION bump_expense_submission_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.submission_version := OLD.submission_version + 1;
  RETURN NEW;
END; $$;
-- +goose StatementEnd
CREATE TRIGGER expenses_submission_version BEFORE UPDATE ON expenses
FOR EACH ROW EXECUTE FUNCTION bump_expense_submission_version();

CREATE TABLE expense_submissions (
  expense_id uuid NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
  id uuid NOT NULL,
  participant_id uuid NOT NULL REFERENCES trip_participants(id) ON DELETE CASCADE,
  base_version bigint NOT NULL,
  items jsonb NOT NULL,
  reason text NOT NULL,
  evidence bytea CHECK (octet_length(evidence) BETWEEN 1 AND 1048576),
  previous_id uuid,
  status text NOT NULL CHECK (status IN ('pending','approved','rejected','superseded')),
  submitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  reviewed_at timestamptz,
  PRIMARY KEY (expense_id,id)
);
CREATE UNIQUE INDEX expense_submission_pending ON expense_submissions(expense_id,participant_id) WHERE status='pending';

-- +goose Down
DROP TABLE expense_submissions;
DROP TRIGGER expenses_submission_version ON expenses;
DROP FUNCTION bump_expense_submission_version();
ALTER TABLE expenses DROP COLUMN submission_version;
