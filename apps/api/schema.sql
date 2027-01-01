CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE app_metadata (
  key text PRIMARY KEY,
  value text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  display_name text NOT NULL,
  email text NULL,
  email_normalized text NULL,
  email_verified boolean NOT NULL DEFAULT false,
  avatar_url text NULL,
  deleted_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX users_email_normalized_idx
  ON users (email_normalized)
  WHERE email_normalized IS NOT NULL;

CREATE INDEX users_deleted_at_idx
  ON users (deleted_at)
  WHERE deleted_at IS NOT NULL;

CREATE TABLE auth_identities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider text NOT NULL,
  provider_subject text NOT NULL,
  email text NULL,
  email_normalized text NULL,
  email_verified boolean NOT NULL DEFAULT false,
  display_name text NULL,
  avatar_url text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT auth_identities_provider_check CHECK (provider IN ('apple', 'kakao')),
  CONSTRAINT auth_identities_provider_subject_unique UNIQUE (provider, provider_subject),
  CONSTRAINT auth_identities_user_provider_unique UNIQUE (user_id, provider)
);

CREATE INDEX auth_identities_verified_email_idx
  ON auth_identities (email_normalized)
  WHERE email_verified = true AND email_normalized IS NOT NULL;

CREATE TABLE auth_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  refresh_token_hash text NOT NULL UNIQUE,
  refresh_token_expires_at timestamptz NOT NULL,
  revoked_at timestamptz NULL,
  last_used_at timestamptz NULL,
  rotated_at timestamptz NULL,
  device_name text NULL,
  platform text NULL,
  user_agent text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX auth_sessions_user_id_idx ON auth_sessions (user_id);
CREATE INDEX auth_sessions_refresh_token_expires_at_idx ON auth_sessions (refresh_token_expires_at);

CREATE TABLE trips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  start_date date NOT NULL,
  end_date date NOT NULL,
  default_currency text NOT NULL,
  default_travel_mode text NOT NULL DEFAULT 'transit',
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT trips_name_length_check CHECK (char_length(name) BETWEEN 1 AND 80),
  CONSTRAINT trips_date_range_check CHECK (start_date <= end_date),
  CONSTRAINT trips_default_currency_check CHECK (default_currency IN ('KRW', 'JPY', 'USD', 'EUR')),
  CONSTRAINT trips_default_travel_mode_check CHECK (default_travel_mode IN ('transit', 'driving'))
);

CREATE INDEX trips_created_by_idx ON trips (created_by);

CREATE TABLE trip_participants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id uuid NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL CONSTRAINT trip_guest_role CHECK (user_id IS NOT NULL OR role = 'member'),
  display_name text NOT NULL,
  joined_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT trip_participants_role_check CHECK (role IN ('owner', 'member')),
  CONSTRAINT trip_participants_display_name_check CHECK (char_length(display_name) BETWEEN 1 AND 80),
  CONSTRAINT trip_participants_trip_user_unique UNIQUE (trip_id, user_id),
  CONSTRAINT trip_participants_id_trip_unique UNIQUE (id, trip_id)
);

CREATE UNIQUE INDEX trip_guest_name_idx ON trip_participants(trip_id,display_name) WHERE user_id IS NULL;
CREATE INDEX trip_participants_user_id_idx ON trip_participants (user_id);
CREATE INDEX trip_participants_trip_id_idx ON trip_participants (trip_id);

CREATE TABLE trip_destinations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id uuid NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  city_name text NOT NULL,
  country_name text NOT NULL,
  country_code text NOT NULL,
  display_name text NOT NULL,
  latitude double precision NOT NULL,
  longitude double precision NOT NULL,
  radius_meters integer NOT NULL,
  provider text NOT NULL,
  provider_place_id text NOT NULL,
  sort_order integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT trip_destinations_city_name_length_check CHECK (char_length(city_name) BETWEEN 1 AND 120),
  CONSTRAINT trip_destinations_country_name_length_check CHECK (char_length(country_name) BETWEEN 1 AND 120),
  CONSTRAINT trip_destinations_country_code_check CHECK (country_code ~ '^[A-Z]{2}$'),
  CONSTRAINT trip_destinations_display_name_length_check CHECK (char_length(display_name) BETWEEN 1 AND 160),
  CONSTRAINT trip_destinations_latitude_check CHECK (latitude BETWEEN -90 AND 90),
  CONSTRAINT trip_destinations_longitude_check CHECK (longitude BETWEEN -180 AND 180),
  CONSTRAINT trip_destinations_radius_meters_check CHECK (radius_meters BETWEEN 1 AND 500000),
  CONSTRAINT trip_destinations_provider_check CHECK (provider IN ('google')),
  CONSTRAINT trip_destinations_provider_place_id_length_check CHECK (char_length(provider_place_id) BETWEEN 1 AND 255),
  CONSTRAINT trip_destinations_sort_order_check CHECK (sort_order >= 0),
  CONSTRAINT trip_destinations_trip_provider_place_unique UNIQUE (trip_id, provider, provider_place_id),
  CONSTRAINT trip_destinations_trip_sort_order_unique UNIQUE (trip_id, sort_order)
);

CREATE INDEX trip_destinations_trip_id_idx ON trip_destinations (trip_id);

CREATE TABLE trip_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id uuid NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  token text NOT NULL,
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  expires_at timestamptz NOT NULL,
  deactivated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT trip_invites_token_length_check CHECK (char_length(token) BETWEEN 32 AND 128),
  CONSTRAINT trip_invites_expiry_after_create_check CHECK (expires_at > created_at)
);

CREATE UNIQUE INDEX trip_invites_token_unique ON trip_invites (token);
CREATE UNIQUE INDEX trip_invites_one_current_per_trip ON trip_invites (trip_id) WHERE deactivated_at IS NULL;
CREATE INDEX trip_invites_trip_id_idx ON trip_invites (trip_id);
CREATE INDEX trip_invites_expires_at_idx ON trip_invites (expires_at);

CREATE TABLE flights (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id uuid NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  flight_number text,
  display_title text NOT NULL,
  departure_airport_text text NOT NULL,
  departure_airport_code text,
  departure_local_date date NOT NULL,
  departure_local_time time NOT NULL,
  departure_time_zone text NOT NULL,
  departure_at timestamptz NOT NULL,
  arrival_airport_text text NOT NULL,
  arrival_airport_code text,
  arrival_local_date date NOT NULL,
  arrival_local_time time NOT NULL,
  arrival_time_zone text NOT NULL,
  arrival_at timestamptz NOT NULL,
  created_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT flights_id_trip_unique UNIQUE (id, trip_id),
  CONSTRAINT flights_display_title_length_check CHECK (char_length(btrim(display_title)) BETWEEN 1 AND 80),
  CONSTRAINT flights_flight_number_length_check CHECK (flight_number IS NULL OR char_length(btrim(flight_number)) BETWEEN 1 AND 20),
  CONSTRAINT flights_departure_airport_text_length_check CHECK (char_length(btrim(departure_airport_text)) BETWEEN 1 AND 120),
  CONSTRAINT flights_arrival_airport_text_length_check CHECK (char_length(btrim(arrival_airport_text)) BETWEEN 1 AND 120),
  CONSTRAINT flights_departure_airport_code_length_check CHECK (departure_airport_code IS NULL OR char_length(btrim(departure_airport_code)) BETWEEN 1 AND 8),
  CONSTRAINT flights_arrival_airport_code_length_check CHECK (arrival_airport_code IS NULL OR char_length(btrim(arrival_airport_code)) BETWEEN 1 AND 8),
  CONSTRAINT flights_departure_time_zone_length_check CHECK (char_length(btrim(departure_time_zone)) BETWEEN 1 AND 80),
  CONSTRAINT flights_arrival_time_zone_length_check CHECK (char_length(btrim(arrival_time_zone)) BETWEEN 1 AND 80),
  CONSTRAINT flights_time_order_check CHECK (arrival_at > departure_at)
);

CREATE INDEX flights_trip_departure_idx ON flights (trip_id, departure_at, id);
CREATE INDEX flights_trip_arrival_idx ON flights (trip_id, arrival_at, id);

CREATE TABLE flight_passengers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  flight_id uuid NOT NULL,
  trip_id uuid NOT NULL,
  participant_id uuid NOT NULL,
  added_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT flight_passengers_flight_participant_unique UNIQUE (flight_id, participant_id),
  CONSTRAINT flight_passengers_flight_trip_fk FOREIGN KEY (flight_id, trip_id) REFERENCES flights(id, trip_id) ON DELETE CASCADE,
  CONSTRAINT flight_passengers_participant_trip_fk FOREIGN KEY (participant_id, trip_id) REFERENCES trip_participants(id, trip_id) ON DELETE CASCADE
);

CREATE INDEX flight_passengers_trip_participant_idx ON flight_passengers (trip_id, participant_id, flight_id);

CREATE TABLE flight_personal_details (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  flight_id uuid NOT NULL,
  trip_id uuid NOT NULL,
  passenger_participant_id uuid NOT NULL,
  created_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reservation_number text,
  seat text,
  check_in_url text,
  boarding_pass_bucket text,
  boarding_pass_object_key text,
  boarding_pass_generation text,
  boarding_pass_content_type text,
  boarding_pass_byte_size integer,
  boarding_pass_uploaded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT flight_personal_details_flight_passenger_unique UNIQUE (flight_id, passenger_participant_id),
  CONSTRAINT flight_personal_details_flight_passenger_fk FOREIGN KEY (flight_id, passenger_participant_id) REFERENCES flight_passengers(flight_id, participant_id) ON DELETE CASCADE,
  CONSTRAINT flight_personal_details_reservation_number_length_check CHECK (reservation_number IS NULL OR char_length(btrim(reservation_number)) BETWEEN 1 AND 80),
  CONSTRAINT flight_personal_details_seat_length_check CHECK (seat IS NULL OR char_length(btrim(seat)) BETWEEN 1 AND 20),
  CONSTRAINT flight_personal_details_check_in_url_length_check CHECK (check_in_url IS NULL OR char_length(btrim(check_in_url)) BETWEEN 1 AND 500),
  CONSTRAINT flight_personal_details_boarding_pass_content_type_check CHECK (boarding_pass_content_type IS NULL OR boarding_pass_content_type IN ('image/jpeg', 'image/png', 'image/webp')),
  CONSTRAINT flight_personal_details_boarding_pass_byte_size_check CHECK (boarding_pass_byte_size IS NULL OR boarding_pass_byte_size BETWEEN 1 AND 10485760),
  CONSTRAINT flight_personal_details_attachment_metadata_check CHECK (
    (
      boarding_pass_bucket IS NULL
      AND boarding_pass_object_key IS NULL
      AND boarding_pass_generation IS NULL
      AND boarding_pass_content_type IS NULL
      AND boarding_pass_byte_size IS NULL
      AND boarding_pass_uploaded_at IS NULL
    )
    OR
    (
      boarding_pass_bucket IS NOT NULL
      AND char_length(btrim(boarding_pass_bucket)) BETWEEN 1 AND 255
      AND boarding_pass_object_key IS NOT NULL
      AND char_length(btrim(boarding_pass_object_key)) BETWEEN 1 AND 512
      AND boarding_pass_generation IS NOT NULL
      AND char_length(btrim(boarding_pass_generation)) BETWEEN 1 AND 80
      AND boarding_pass_content_type IN ('image/jpeg', 'image/png', 'image/webp')
      AND boarding_pass_byte_size BETWEEN 1 AND 10485760
      AND boarding_pass_uploaded_at IS NOT NULL
    )
  )
);

CREATE INDEX flight_personal_details_trip_passenger_idx ON flight_personal_details (trip_id, passenger_participant_id, flight_id);

CREATE TABLE storage_object_deletion_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket text NOT NULL,
  object_key text NOT NULL,
  object_generation text,
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  CONSTRAINT storage_object_deletion_jobs_bucket_length_check CHECK (char_length(btrim(bucket)) BETWEEN 1 AND 255),
  CONSTRAINT storage_object_deletion_jobs_object_key_length_check CHECK (char_length(btrim(object_key)) BETWEEN 1 AND 512),
  CONSTRAINT storage_object_deletion_jobs_generation_length_check CHECK (object_generation IS NULL OR char_length(btrim(object_generation)) BETWEEN 1 AND 80),
  CONSTRAINT storage_object_deletion_jobs_reason_check CHECK (reason IN ('replace', 'delete', 'participant_removed', 'trip_deleted', 'orphaned_upload', 'receipt_draft_cancelled', 'receipt_draft_expired', 'receipt_replaced', 'receipt_deleted', 'expense_deleted')),
  CONSTRAINT storage_object_deletion_jobs_status_check CHECK (status IN ('pending', 'running', 'succeeded', 'failed')),
  CONSTRAINT storage_object_deletion_jobs_attempts_check CHECK (attempts >= 0)
);

CREATE INDEX storage_object_deletion_jobs_pending_idx
  ON storage_object_deletion_jobs (status, next_attempt_at, id)
  WHERE status IN ('pending', 'failed');

CREATE UNIQUE INDEX storage_object_deletion_jobs_active_unique
  ON storage_object_deletion_jobs (bucket, object_key, COALESCE(object_generation, ''))
  WHERE status IN ('pending', 'running');

CREATE TABLE trip_places (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id uuid NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  name text NOT NULL,
  address text NOT NULL,
  place_type text NOT NULL,
  provider text NOT NULL DEFAULT 'manual',
  google_place_id text,
  latitude double precision,
  longitude double precision,
  google_primary_type text,
  google_types text[] NOT NULL DEFAULT ARRAY[]::text[],
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT trip_places_name_length_check CHECK (char_length(name) BETWEEN 1 AND 120),
  CONSTRAINT trip_places_place_type_check CHECK (place_type IN ('sights', 'food', 'lodging', 'cafe', 'shopping', 'transport', 'etc')),
  CONSTRAINT trip_places_provider_check CHECK (provider IN ('manual', 'google')),
  CONSTRAINT trip_places_google_metadata_check CHECK (
    (
      provider = 'manual'
      AND google_place_id IS NULL
      AND latitude IS NULL
      AND longitude IS NULL
      AND google_primary_type IS NULL
      AND cardinality(google_types) = 0
    )
    OR
    (
      provider = 'google'
      AND google_place_id IS NOT NULL
      AND char_length(btrim(google_place_id)) BETWEEN 1 AND 255
      AND latitude IS NOT NULL
      AND latitude BETWEEN -90 AND 90
      AND longitude IS NOT NULL
      AND longitude BETWEEN -180 AND 180
      AND google_primary_type IS NOT NULL
      AND char_length(btrim(google_primary_type)) > 0
      AND cardinality(google_types) > 0
    )
  ),
  CONSTRAINT trip_places_id_trip_unique UNIQUE (id, trip_id)
);

CREATE UNIQUE INDEX trip_places_trip_google_place_unique
  ON trip_places (trip_id, google_place_id)
  WHERE provider = 'google';

CREATE TABLE trip_place_bookmarks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id uuid NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  trip_place_id uuid NOT NULL,
  category text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT trip_place_bookmarks_category_check CHECK (category IN ('sights', 'food', 'lodging', 'cafe', 'shopping', 'transport', 'etc')),
  CONSTRAINT trip_place_bookmarks_trip_place_fk FOREIGN KEY (trip_place_id, trip_id) REFERENCES trip_places(id, trip_id) ON DELETE CASCADE,
  CONSTRAINT trip_place_bookmarks_trip_place_unique UNIQUE (trip_id, trip_place_id)
);

CREATE INDEX trip_place_bookmarks_trip_id_idx
  ON trip_place_bookmarks (trip_id, created_at, id);

CREATE TABLE trip_days (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id uuid NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  date date NOT NULL,
  day_order integer NOT NULL,
  lodging_trip_place_id uuid,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT trip_days_day_order_check CHECK (day_order >= 1),
  CONSTRAINT trip_days_trip_date_unique UNIQUE (trip_id, date),
  CONSTRAINT trip_days_id_trip_unique UNIQUE (id, trip_id),
  CONSTRAINT trip_days_lodging_trip_place_fk
    FOREIGN KEY (lodging_trip_place_id, trip_id)
    REFERENCES trip_places(id, trip_id)
    ON DELETE SET NULL (lodging_trip_place_id)
);

CREATE UNIQUE INDEX trip_days_active_order_unique
  ON trip_days (trip_id, day_order)
  WHERE deleted_at IS NULL;

CREATE INDEX trip_days_trip_active_date_idx
  ON trip_days (trip_id, date)
  WHERE deleted_at IS NULL;

CREATE TABLE schedule_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id uuid NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  trip_day_id uuid NOT NULL,
  trip_place_id uuid NOT NULL,
  item_order integer NOT NULL,
  rank text COLLATE "C" NOT NULL,
  version integer NOT NULL DEFAULT 1,
  start_time time,
  end_time time,
  place_title text,
  place_memo text,
  arrived_at timestamptz,
  skipped_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT schedule_items_item_order_check CHECK (item_order >= 1),
  CONSTRAINT schedule_items_version_check CHECK (version >= 1),
  CONSTRAINT schedule_items_arrived_skipped_exclusive CHECK (arrived_at IS NULL OR skipped_at IS NULL),
  CONSTRAINT schedule_items_time_range_check CHECK (end_time IS NULL OR (start_time IS NOT NULL AND end_time > start_time)),
  CONSTRAINT schedule_items_place_title_check CHECK (place_title IS NOT NULL AND char_length(btrim(place_title)) BETWEEN 1 AND 120),
  CONSTRAINT schedule_items_place_memo_check CHECK ((place_memo IS NULL OR char_length(place_memo) <= 1000)),
  CONSTRAINT schedule_items_backing_check CHECK (trip_place_id IS NOT NULL AND place_title IS NOT NULL),
  CONSTRAINT schedule_items_trip_day_fk FOREIGN KEY (trip_day_id, trip_id) REFERENCES trip_days(id, trip_id) ON DELETE RESTRICT,
  CONSTRAINT schedule_items_trip_place_fk FOREIGN KEY (trip_place_id, trip_id) REFERENCES trip_places(id, trip_id) ON DELETE RESTRICT,
  CONSTRAINT schedule_items_id_day_trip_unique UNIQUE (id, trip_day_id, trip_id)
);

CREATE UNIQUE INDEX schedule_items_active_day_order_unique
  ON schedule_items (trip_day_id, item_order)
  WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX schedule_items_active_day_rank_unique
  ON schedule_items (trip_day_id, rank)
  WHERE deleted_at IS NULL;

CREATE INDEX schedule_items_trip_day_rank_idx
  ON schedule_items (trip_day_id, rank)
  WHERE deleted_at IS NULL;

CREATE INDEX schedule_items_trip_place_idx
  ON schedule_items (trip_id, trip_place_id)
  WHERE deleted_at IS NULL;

CREATE TABLE expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id uuid REFERENCES trips(id) ON DELETE CASCADE,
  event_id uuid NULL,
  anchor_type text NOT NULL,
  trip_day_id uuid,
  schedule_item_id uuid,
  expense_date date NOT NULL,
  title text,
  trip_place_id uuid REFERENCES trip_places(id) ON DELETE SET NULL,
  place_name text,
  place_address text,
  place_type text,
  amount_minor bigint NOT NULL,
  currency text NOT NULL,
  expense_category text NOT NULL DEFAULT 'etc',
  expense_kind text NOT NULL DEFAULT 'regular',
  split_policy text NOT NULL DEFAULT 'equal',
  payer_participant_id uuid REFERENCES trip_participants(id) ON DELETE SET NULL,
  payer_event_participant_id uuid NULL,
  payer_display_name text NOT NULL,
  memo text,
  client_mutation_id text,
  include_in_settlement boolean NOT NULL DEFAULT true,
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT expenses_id_trip_unique UNIQUE (id, trip_id),
  CONSTRAINT expenses_scope_check CHECK (trip_id IS NOT NULL OR event_id IS NOT NULL),
  CONSTRAINT expenses_anchor_type_check CHECK (anchor_type IN ('trip', 'trip_day', 'schedule_item', 'event')),
  CONSTRAINT expenses_anchor_columns_check CHECK (
    (anchor_type = 'trip' AND trip_id IS NOT NULL AND trip_day_id IS NULL AND schedule_item_id IS NULL)
    OR (anchor_type = 'trip_day' AND trip_id IS NOT NULL AND trip_day_id IS NOT NULL AND schedule_item_id IS NULL)
    OR (anchor_type = 'schedule_item' AND trip_id IS NOT NULL AND trip_day_id IS NOT NULL AND schedule_item_id IS NOT NULL)
    OR (anchor_type = 'event' AND event_id IS NOT NULL AND trip_day_id IS NULL AND schedule_item_id IS NULL AND trip_place_id IS NULL)
  ),
  CONSTRAINT expenses_trip_day_fk FOREIGN KEY (trip_day_id, trip_id) REFERENCES trip_days(id, trip_id) ON DELETE RESTRICT,
  CONSTRAINT expenses_schedule_item_fk FOREIGN KEY (schedule_item_id, trip_day_id, trip_id) REFERENCES schedule_items(id, trip_day_id, trip_id) ON DELETE RESTRICT,
  CONSTRAINT expenses_title_length_check CHECK (title IS NULL OR char_length(btrim(title)) BETWEEN 1 AND 120),
  CONSTRAINT expenses_place_name_length_check CHECK (char_length(place_name) BETWEEN 1 AND 120),
  CONSTRAINT expenses_place_address_length_check CHECK (char_length(place_address) BETWEEN 1 AND 240),
  CONSTRAINT expenses_place_type_check CHECK (place_type IS NULL OR place_type IN ('sights', 'food', 'lodging', 'cafe', 'shopping', 'transport', 'etc')),
  CONSTRAINT expenses_amount_minor_check CHECK (amount_minor > 0),
  CONSTRAINT expenses_currency_check CHECK (currency IN ('KRW', 'JPY', 'USD', 'EUR')),
  CONSTRAINT expenses_expense_category_check CHECK (expense_category IN ('cafe', 'etc', 'food', 'lodging', 'shopping', 'sights', 'transport')),
  CONSTRAINT expenses_expense_kind_check CHECK (expense_kind IN ('regular', 'public_fund')),
  CONSTRAINT expenses_split_policy_check CHECK (split_policy IN ('equal', 'manual')),
  CONSTRAINT expenses_payer_scope_check CHECK (NOT (payer_participant_id IS NOT NULL AND payer_event_participant_id IS NOT NULL)),
  CONSTRAINT expenses_payer_display_name_length_check CHECK (char_length(payer_display_name) BETWEEN 1 AND 80),
  CONSTRAINT expenses_memo_length_check CHECK (memo IS NULL OR char_length(memo) <= 240),
  CONSTRAINT expenses_client_mutation_id_length_check CHECK (
    client_mutation_id IS NULL
    OR char_length(btrim(client_mutation_id)) BETWEEN 1 AND 80
  )
);

CREATE INDEX expenses_trip_anchor_date_created_idx ON expenses (trip_id, anchor_type, expense_date DESC, created_at DESC);
CREATE INDEX expenses_trip_day_created_idx ON expenses (trip_id, trip_day_id, created_at DESC) WHERE trip_day_id IS NOT NULL;
CREATE INDEX expenses_trip_schedule_item_idx ON expenses (trip_id, schedule_item_id) WHERE schedule_item_id IS NOT NULL;
CREATE INDEX expenses_trip_place_idx ON expenses (trip_id, trip_place_id) WHERE trip_place_id IS NOT NULL;
CREATE INDEX expenses_payer_participant_idx ON expenses (payer_participant_id) WHERE payer_participant_id IS NOT NULL;
CREATE INDEX expenses_event_created_idx ON expenses (event_id, created_at DESC, id DESC) WHERE event_id IS NOT NULL;
CREATE INDEX expenses_event_settlement_idx ON expenses (event_id, include_in_settlement, created_at, id) WHERE event_id IS NOT NULL;
CREATE INDEX expenses_payer_event_participant_idx ON expenses (payer_event_participant_id) WHERE payer_event_participant_id IS NOT NULL;
CREATE UNIQUE INDEX expenses_client_mutation_unique_idx ON expenses (trip_id, created_by, client_mutation_id) WHERE client_mutation_id IS NOT NULL;
CREATE UNIQUE INDEX expenses_event_client_mutation_unique_idx ON expenses (event_id, created_by, client_mutation_id) WHERE event_id IS NOT NULL AND client_mutation_id IS NOT NULL;

CREATE TABLE expense_splits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  expense_id uuid NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
  participant_id uuid REFERENCES trip_participants(id) ON DELETE SET NULL,
  event_participant_id uuid NULL,
  participant_display_name text NOT NULL,
  amount_minor bigint NOT NULL,
  split_order integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT expense_splits_display_name_length_check CHECK (char_length(participant_display_name) BETWEEN 1 AND 80),
  CONSTRAINT expense_splits_amount_minor_check CHECK (amount_minor >= 0),
  CONSTRAINT expense_splits_order_check CHECK (split_order >= 1),
  CONSTRAINT expense_splits_participant_scope_check CHECK (NOT (participant_id IS NOT NULL AND event_participant_id IS NOT NULL)),
  CONSTRAINT expense_splits_expense_order_unique UNIQUE (expense_id, split_order)
);

CREATE INDEX expense_splits_participant_idx ON expense_splits (participant_id) WHERE participant_id IS NOT NULL;
CREATE INDEX expense_splits_event_participant_idx ON expense_splits (event_participant_id) WHERE event_participant_id IS NOT NULL;

CREATE TABLE expense_receipt_drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id uuid NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  created_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  capture_mode text NOT NULL,
  objects_json jsonb NOT NULL,
  image_count integer NOT NULL,
  content_type text NOT NULL,
  byte_size integer NOT NULL,
  uploaded_at timestamptz NOT NULL,
  extraction_json jsonb NOT NULL,
  confidence text NOT NULL,
  warnings text[] NOT NULL DEFAULT ARRAY[]::text[],
  status text NOT NULL DEFAULT 'draft',
  expires_at timestamptz NOT NULL,
  used_expense_id uuid REFERENCES expenses(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT expense_receipt_drafts_capture_mode_check CHECK (capture_mode IN ('single', 'split')),
  CONSTRAINT expense_receipt_drafts_content_type_check CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp')),
  CONSTRAINT expense_receipt_drafts_image_count_check CHECK (image_count BETWEEN 1 AND 2),
  CONSTRAINT expense_receipt_drafts_byte_size_check CHECK (byte_size BETWEEN 1 AND 20971520),
  CONSTRAINT expense_receipt_drafts_objects_array_check CHECK (jsonb_typeof(objects_json) = 'array' AND jsonb_array_length(objects_json) = image_count),
  CONSTRAINT expense_receipt_drafts_confidence_check CHECK (confidence IN ('high', 'medium', 'low')),
  CONSTRAINT expense_receipt_drafts_status_check CHECK (status IN ('draft', 'used', 'cancelled', 'expired')),
  CONSTRAINT expense_receipt_drafts_expiry_check CHECK (expires_at > created_at),
  CONSTRAINT expense_receipt_drafts_extraction_object_check CHECK (jsonb_typeof(extraction_json) = 'object'),
  CONSTRAINT expense_receipt_drafts_used_status_check CHECK ((status = 'used') = (used_expense_id IS NOT NULL))
);

CREATE INDEX expense_receipt_drafts_trip_user_status_idx
  ON expense_receipt_drafts (trip_id, created_by_user_id, status, expires_at, id);

CREATE INDEX expense_receipt_drafts_expired_idx
  ON expense_receipt_drafts (expires_at, id)
  WHERE status = 'draft';

CREATE TABLE expense_receipts (
  expense_id uuid PRIMARY KEY,
  trip_id uuid NOT NULL,
  uploaded_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  objects_json jsonb NOT NULL,
  image_count integer NOT NULL,
  content_type text NOT NULL,
  byte_size integer NOT NULL,
  uploaded_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT expense_receipts_expense_trip_fk FOREIGN KEY (expense_id, trip_id) REFERENCES expenses(id, trip_id) ON DELETE CASCADE,
  CONSTRAINT expense_receipts_content_type_check CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp')),
  CONSTRAINT expense_receipts_image_count_check CHECK (image_count BETWEEN 1 AND 2),
  CONSTRAINT expense_receipts_byte_size_check CHECK (byte_size BETWEEN 1 AND 20971520),
  CONSTRAINT expense_receipts_objects_array_check CHECK (jsonb_typeof(objects_json) = 'array' AND jsonb_array_length(objects_json) = image_count)
);

CREATE INDEX expense_receipts_trip_expense_idx ON expense_receipts (trip_id, expense_id);

CREATE TABLE notification_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type text NOT NULL,
  trip_id uuid NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  actor_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  entity_type text NOT NULL,
  entity_id uuid NOT NULL,
  idempotency_key text NOT NULL UNIQUE,
  payload_json jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT notification_events_event_type_check CHECK (event_type IN ('expense.created')),
  CONSTRAINT notification_events_entity_type_check CHECK (entity_type IN ('expense')),
  CONSTRAINT notification_events_idempotency_key_length_check CHECK (char_length(btrim(idempotency_key)) BETWEEN 1 AND 160),
  CONSTRAINT notification_events_payload_object_check CHECK (jsonb_typeof(payload_json) = 'object')
);

CREATE INDEX notification_events_trip_created_idx ON notification_events (trip_id, created_at DESC, id DESC);
CREATE INDEX notification_events_entity_idx ON notification_events (entity_type, entity_id);

CREATE TABLE user_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES notification_events(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  trip_id uuid NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  recipient_reason text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  action_path text NOT NULL,
  snapshot_json jsonb NOT NULL,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT user_notifications_event_user_unique UNIQUE (event_id, user_id),
  CONSTRAINT user_notifications_recipient_reason_check CHECK (recipient_reason IN ('creator', 'payer', 'split_participant', 'payer_split_participant')),
  CONSTRAINT user_notifications_title_length_check CHECK (char_length(btrim(title)) BETWEEN 1 AND 120),
  CONSTRAINT user_notifications_body_length_check CHECK (char_length(btrim(body)) BETWEEN 1 AND 240),
  CONSTRAINT user_notifications_action_path_length_check CHECK (char_length(btrim(action_path)) BETWEEN 1 AND 500),
  CONSTRAINT user_notifications_snapshot_object_check CHECK (jsonb_typeof(snapshot_json) = 'object')
);

CREATE INDEX user_notifications_user_created_idx ON user_notifications (user_id, created_at DESC, id DESC);
CREATE INDEX user_notifications_trip_idx ON user_notifications (trip_id, created_at DESC, id DESC);

CREATE TABLE user_push_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  installation_id text NOT NULL,
  expo_push_token text NOT NULL,
  platform text NOT NULL,
  status text NOT NULL DEFAULT 'active',
  last_registered_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  invalidated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT user_push_tokens_user_installation_unique UNIQUE (user_id, installation_id),
  CONSTRAINT user_push_tokens_installation_length_check CHECK (char_length(btrim(installation_id)) BETWEEN 8 AND 120),
  CONSTRAINT user_push_tokens_expo_token_length_check CHECK (char_length(btrim(expo_push_token)) BETWEEN 20 AND 255),
  CONSTRAINT user_push_tokens_platform_check CHECK (platform IN ('ios', 'android')),
  CONSTRAINT user_push_tokens_status_check CHECK (status IN ('active', 'revoked', 'invalid'))
);

CREATE UNIQUE INDEX user_push_tokens_active_token_unique ON user_push_tokens (expo_push_token) WHERE status = 'active';
CREATE INDEX user_push_tokens_user_status_idx ON user_push_tokens (user_id, status, updated_at DESC);

CREATE TABLE notification_push_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  notification_id uuid NOT NULL REFERENCES user_notifications(id) ON DELETE CASCADE,
  push_token_id uuid REFERENCES user_push_tokens(id) ON DELETE SET NULL,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider text NOT NULL,
  expo_push_token_snapshot text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  data_json jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  claimed_at timestamptz,
  last_error text,
  provider_message_id text,
  processed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT notification_push_outbox_notification_token_unique UNIQUE (notification_id, push_token_id),
  CONSTRAINT notification_push_outbox_provider_check CHECK (provider IN ('expo')),
  CONSTRAINT notification_push_outbox_token_length_check CHECK (char_length(btrim(expo_push_token_snapshot)) BETWEEN 20 AND 255),
  CONSTRAINT notification_push_outbox_title_length_check CHECK (char_length(btrim(title)) BETWEEN 1 AND 120),
  CONSTRAINT notification_push_outbox_body_length_check CHECK (char_length(btrim(body)) BETWEEN 1 AND 240),
  CONSTRAINT notification_push_outbox_data_object_check CHECK (jsonb_typeof(data_json) = 'object'),
  CONSTRAINT notification_push_outbox_status_check CHECK (status IN ('pending', 'running', 'succeeded', 'failed', 'dead', 'skipped')),
  CONSTRAINT notification_push_outbox_attempts_check CHECK (attempts >= 0)
);

CREATE INDEX notification_push_outbox_due_idx
  ON notification_push_outbox (status, next_attempt_at, id)
  WHERE status IN ('pending', 'failed');

CREATE INDEX notification_push_outbox_running_idx
  ON notification_push_outbox (status, claimed_at, id)
  WHERE status = 'running';

CREATE TABLE meetings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 200),
  visibility text NOT NULL,
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT meetings_name_length_check CHECK (char_length(name) BETWEEN 1 AND 80),
  CONSTRAINT meetings_visibility_check CHECK (visibility IN ('saved', 'one_off'))
);

CREATE INDEX meetings_created_by_idx ON meetings (created_by);
CREATE INDEX meetings_saved_created_idx ON meetings (created_at DESC, id DESC) WHERE visibility = 'saved';

CREATE TABLE meeting_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id uuid NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL,
  display_name text NOT NULL,
  joined_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT meeting_members_role_check CHECK (role IN ('owner', 'member')),
  CONSTRAINT meeting_members_display_name_check CHECK (char_length(display_name) BETWEEN 1 AND 80),
  CONSTRAINT meeting_members_meeting_user_unique UNIQUE (meeting_id, user_id)
);

CREATE INDEX meeting_members_user_id_idx ON meeting_members (user_id);
CREATE INDEX meeting_members_meeting_id_idx ON meeting_members (meeting_id);

CREATE TABLE meeting_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id uuid NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  token text NOT NULL,
  expires_at timestamptz NOT NULL,
  deactivated_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT meeting_invites_token_length_check CHECK (char_length(token) BETWEEN 32 AND 128),
  CONSTRAINT meeting_invites_expiry_after_create_check CHECK (expires_at > created_at)
);

CREATE UNIQUE INDEX meeting_invites_token_unique ON meeting_invites (token);
CREATE UNIQUE INDEX meeting_invites_one_current_per_meeting ON meeting_invites (meeting_id) WHERE deactivated_at IS NULL;
CREATE INDEX meeting_invites_meeting_id_idx ON meeting_invites (meeting_id);
CREATE INDEX meeting_invites_expires_at_idx ON meeting_invites (expires_at);

CREATE TABLE events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id uuid NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  title text NOT NULL,
  start_date date NOT NULL,
  end_date date NOT NULL,
  default_currency text NOT NULL,
  start_time text NULL,
  place_name text NULL,
  place_address text NULL,
  category text NULL,
  status text NOT NULL DEFAULT 'planned',
  trip_id uuid NULL REFERENCES trips(id) ON DELETE SET NULL,
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT events_event_type_check CHECK (event_type IN ('trip', 'outing')),
  CONSTRAINT events_title_length_check CHECK (char_length(title) BETWEEN 1 AND 80),
  CONSTRAINT events_date_range_check CHECK (start_date <= end_date),
  CONSTRAINT events_default_currency_check CHECK (default_currency IN ('KRW', 'JPY', 'USD', 'EUR')),
  CONSTRAINT events_start_time_check CHECK (start_time IS NULL OR start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  CONSTRAINT events_place_name_length_check CHECK (place_name IS NULL OR char_length(place_name) BETWEEN 1 AND 120),
  CONSTRAINT events_place_address_length_check CHECK (place_address IS NULL OR char_length(place_address) BETWEEN 1 AND 240),
  CONSTRAINT events_category_check CHECK (category IS NULL OR category IN ('date', 'friends', 'meal', 'cafe', 'activity', 'custom')),
  CONSTRAINT events_status_check CHECK (status IN ('planned', 'completed', 'cancelled')),
  CONSTRAINT events_trip_id_unique UNIQUE (trip_id)
);

CREATE INDEX events_meeting_id_idx ON events (meeting_id);
CREATE INDEX events_created_by_idx ON events (created_by);
CREATE INDEX events_date_range_idx ON events (start_date, end_date, id);

CREATE TABLE event_participants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  meeting_member_id uuid NULL REFERENCES meeting_members(id) ON DELETE SET NULL,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL,
  display_name text NOT NULL,
  joined_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT event_participants_role_check CHECK (role IN ('owner', 'member')),
  CONSTRAINT event_participants_display_name_check CHECK (char_length(display_name) BETWEEN 1 AND 80),
  CONSTRAINT event_participants_event_user_unique UNIQUE (event_id, user_id)
);

CREATE INDEX event_participants_user_id_idx ON event_participants (user_id);
CREATE INDEX event_participants_event_id_idx ON event_participants (event_id);
CREATE INDEX event_participants_meeting_member_id_idx ON event_participants (meeting_member_id) WHERE meeting_member_id IS NOT NULL;

ALTER TABLE expenses
  ADD CONSTRAINT expenses_event_id_fk FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE,
  ADD CONSTRAINT expenses_payer_event_participant_id_fk FOREIGN KEY (payer_event_participant_id) REFERENCES event_participants(id) ON DELETE SET NULL;

ALTER TABLE expense_splits
  ADD CONSTRAINT expense_splits_event_participant_id_fk FOREIGN KEY (event_participant_id) REFERENCES event_participants(id) ON DELETE SET NULL;
ALTER TABLE events ADD COLUMN ledger_closed_at timestamptz;
CREATE TABLE settlement_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES events(id) ON DELETE RESTRICT,
  sender_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  receiver_id uuid REFERENCES users(id) ON DELETE RESTRICT,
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
CREATE FUNCTION assert_ledger_open(eid uuid, tid uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE closed timestamptz;
BEGIN
  -- FOR SHARE conflicts with closing the ledger. A queued writer rechecks the
  -- current row version after the closer commits (including legacy trip inserts).
  FOR closed IN SELECT ledger_closed_at FROM events WHERE id=eid OR trip_id=tid ORDER BY id FOR SHARE LOOP
    IF closed IS NOT NULL THEN RAISE EXCEPTION 'ledger closed' USING ERRCODE='P0441'; END IF;
  END LOOP;
END; $$;
CREATE FUNCTION guard_closed_expenses() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN PERFORM assert_ledger_open(OLD.event_id, OLD.trip_id); END IF;
  IF TG_OP <> 'DELETE' THEN PERFORM assert_ledger_open(NEW.event_id, NEW.trip_id); RETURN NEW; END IF;
  RETURN OLD;
END; $$;
CREATE TRIGGER expenses_guard_closed BEFORE INSERT OR UPDATE OR DELETE ON expenses FOR EACH ROW EXECUTE FUNCTION guard_closed_expenses();
CREATE FUNCTION guard_closed_splits() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN PERFORM assert_ledger_open(event_id, trip_id) FROM expenses WHERE id=OLD.expense_id; END IF;
  IF TG_OP <> 'DELETE' THEN PERFORM assert_ledger_open(event_id, trip_id) FROM expenses WHERE id=NEW.expense_id; RETURN NEW; END IF;
  RETURN OLD;
END; $$;
CREATE TRIGGER splits_guard_closed BEFORE INSERT OR UPDATE OR DELETE ON expense_splits FOR EACH ROW EXECUTE FUNCTION guard_closed_splits();
CREATE TRIGGER receipts_guard_closed BEFORE INSERT OR UPDATE OR DELETE ON expense_receipts FOR EACH ROW EXECUTE FUNCTION guard_closed_splits();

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

-- A missing row is a pending transfer, including requests closed before this migration.
CREATE TABLE settlement_transfer_progress (
    request_id uuid PRIMARY KEY REFERENCES settlement_requests(id) ON DELETE CASCADE,
    sent_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    confirmed_at timestamptz
);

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
CREATE TABLE receipt_draft_operations (
  trip_id uuid NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  operation_key text NOT NULL CHECK (length(operation_key) BETWEEN 1 AND 128),
  fingerprint bytea NOT NULL,
  attempt_id uuid NOT NULL,
  retry_after timestamptz NOT NULL,
  completed boolean NOT NULL DEFAULT false,
  draft_id uuid REFERENCES expense_receipt_drafts(id) ON DELETE SET NULL,
  PRIMARY KEY (trip_id, user_id, operation_key)
);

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

CREATE FUNCTION protect_refunded_expense() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM expense_refunds WHERE expense_id=OLD.id) THEN
    RAISE EXCEPTION 'expense has recorded refunds' USING ERRCODE='P0498';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER expenses_guard_refund BEFORE UPDATE OR DELETE ON expenses
FOR EACH ROW EXECUTE FUNCTION protect_refunded_expense();
ALTER TABLE wallet_transactions ADD COLUMN recorded_at timestamptz;
ALTER TABLE wallet_transactions ALTER COLUMN recorded_at SET DEFAULT now();

ALTER TABLE expenses ADD COLUMN submission_version bigint NOT NULL DEFAULT 1;
CREATE FUNCTION bump_expense_submission_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.submission_version := OLD.submission_version + 1;
  RETURN NEW;
END; $$;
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
