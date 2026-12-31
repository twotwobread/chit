-- +goose Up
ALTER TABLE meetings ADD COLUMN description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 200);

-- +goose Down
ALTER TABLE meetings DROP COLUMN description;
