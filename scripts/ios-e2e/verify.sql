-- This is a fresh, single-user test database. Never export personal data or tokens.
\set ON_ERROR_STOP on
WITH actor AS (
  SELECT u.id FROM users u JOIN auth_identities i ON i.user_id = u.id
  WHERE i.provider = 'apple' AND i.provider_subject = 'apple-dev-user' AND u.deleted_at IS NULL
), owned AS (
  SELECT t.* FROM trips t JOIN actor a ON t.created_by = a.id
  JOIN trip_participants p ON p.trip_id = t.id AND p.user_id = a.id AND p.role = 'owner'
  JOIN trip_destinations d ON d.trip_id = t.id AND d.city_name = '오사카' AND d.country_code = 'JP'
  WHERE t.name = '오사카 1박 2일' AND t.default_currency = 'KRW'
    AND t.start_date = :'start_date'::date AND t.end_date = :'end_date'::date
)
SELECT (SELECT count(*) FROM users) = 1 AND (SELECT count(*) FROM actor) = 1 AS account,
       (SELECT count(*) FROM auth_sessions s JOIN actor a ON a.id = s.user_id
         WHERE s.platform = 'ios' AND s.revoked_at IS NULL AND s.refresh_token_expires_at > now()) = 1 AS session,
       (SELECT count(*) FROM trips) = 1 AND (SELECT count(*) FROM owned) = 1 AS trip
\gset
\echo development_account=:account active_session=:session single_owned_trip=:trip
SELECT :'account'::boolean AND :'session'::boolean AND :'trip'::boolean AS passed
\gset
\if :passed
  \echo PASS
\else
  \quit
\endif
