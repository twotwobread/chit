-- +goose Up
ALTER TABLE events ADD COLUMN ledger_closed_at timestamptz;
CREATE TABLE settlement_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES events(id) ON DELETE RESTRICT,
  sender_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  receiver_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  sender_name text NOT NULL,
  receiver_name text NOT NULL,
  currency text NOT NULL,
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, sender_id, receiver_id, currency),
  CHECK (sender_id <> receiver_id)
);
CREATE INDEX settlement_requests_sender_idx ON settlement_requests(sender_id, created_at DESC, id);
CREATE INDEX settlement_requests_receiver_idx ON settlement_requests(receiver_id, created_at DESC, id);
-- +goose StatementBegin
CREATE FUNCTION assert_ledger_open(eid uuid, tid uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE closed timestamptz;
BEGIN
  -- FOR SHARE conflicts with closing the ledger. A queued writer rechecks the
  -- current row version after the closer commits (including legacy trip inserts).
  FOR closed IN SELECT ledger_closed_at FROM events WHERE id=eid OR trip_id=tid ORDER BY id FOR SHARE LOOP
    IF closed IS NOT NULL THEN RAISE EXCEPTION 'ledger closed' USING ERRCODE='P0441'; END IF;
  END LOOP;
END; $$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE FUNCTION guard_closed_expenses() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN PERFORM assert_ledger_open(OLD.event_id, OLD.trip_id); END IF;
  IF TG_OP <> 'DELETE' THEN PERFORM assert_ledger_open(NEW.event_id, NEW.trip_id); RETURN NEW; END IF;
  RETURN OLD;
END; $$;
-- +goose StatementEnd
CREATE TRIGGER expenses_guard_closed BEFORE INSERT OR UPDATE OR DELETE ON expenses FOR EACH ROW EXECUTE FUNCTION guard_closed_expenses();
-- +goose StatementBegin
CREATE FUNCTION guard_closed_splits() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN PERFORM assert_ledger_open(event_id, trip_id) FROM expenses WHERE id=OLD.expense_id; END IF;
  IF TG_OP <> 'DELETE' THEN PERFORM assert_ledger_open(event_id, trip_id) FROM expenses WHERE id=NEW.expense_id; RETURN NEW; END IF;
  RETURN OLD;
END; $$;
-- +goose StatementEnd
CREATE TRIGGER splits_guard_closed BEFORE INSERT OR UPDATE OR DELETE ON expense_splits FOR EACH ROW EXECUTE FUNCTION guard_closed_splits();
CREATE TRIGGER receipts_guard_closed BEFORE INSERT OR UPDATE OR DELETE ON expense_receipts FOR EACH ROW EXECUTE FUNCTION guard_closed_splits();
-- +goose Down
DROP TRIGGER receipts_guard_closed ON expense_receipts;
DROP TRIGGER splits_guard_closed ON expense_splits;
DROP FUNCTION guard_closed_splits();
DROP TRIGGER expenses_guard_closed ON expenses;
DROP FUNCTION guard_closed_expenses();
DROP FUNCTION assert_ledger_open(uuid, uuid);
DROP TABLE settlement_requests;
ALTER TABLE events DROP COLUMN ledger_closed_at;
