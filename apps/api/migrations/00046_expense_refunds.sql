-- +goose Up
CREATE TABLE expense_refunds (
  expense_id uuid NOT NULL REFERENCES expenses(id) ON DELETE RESTRICT,
  operation_id uuid NOT NULL,
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload->'allocations') = 'array'),
  participant_names jsonb NOT NULL,
  PRIMARY KEY (expense_id, operation_id)
);
CREATE TRIGGER refunds_guard_closed BEFORE INSERT OR UPDATE OR DELETE ON expense_refunds
FOR EACH ROW EXECUTE FUNCTION guard_closed_splits();

-- +goose StatementBegin
CREATE FUNCTION protect_refunded_expense() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM expense_refunds WHERE expense_id=OLD.id) THEN
    RAISE EXCEPTION 'expense has recorded refunds' USING ERRCODE='P0498';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END; $$;
-- +goose StatementEnd
CREATE TRIGGER expenses_guard_refund BEFORE UPDATE OR DELETE ON expenses
FOR EACH ROW EXECUTE FUNCTION protect_refunded_expense();

-- +goose Down
DROP TRIGGER expenses_guard_refund ON expenses;
DROP FUNCTION protect_refunded_expense();
DROP TABLE expense_refunds;
