-- +goose Up
ALTER TABLE trip_participants ALTER COLUMN user_id DROP NOT NULL,
  ADD CONSTRAINT trip_guest_role CHECK (user_id IS NOT NULL OR role = 'member');
ALTER TABLE settlement_requests ALTER COLUMN sender_id DROP NOT NULL, ALTER COLUMN receiver_id DROP NOT NULL;

CREATE UNIQUE INDEX trip_guest_name_idx ON trip_participants(trip_id,display_name) WHERE user_id IS NULL;

-- +goose Down
DROP INDEX trip_guest_name_idx;
ALTER TABLE settlement_requests ALTER COLUMN sender_id SET NOT NULL, ALTER COLUMN receiver_id SET NOT NULL;
ALTER TABLE trip_participants DROP CONSTRAINT trip_guest_role, ALTER COLUMN user_id SET NOT NULL;
