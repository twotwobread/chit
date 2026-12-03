// Public, reviewed Chit mapping. This is not a user-supplied execution policy.
// No command/output-path overrides: changes require code review.
export const LOCAL_ENV_CONFIG = Object.freeze({
  project: 'i-um-488511',
  targetName: '.env',
  variables: Object.freeze([
    Object.freeze({ key: 'AUTH_TOKEN_SECRET', source: 'random' }),
    Object.freeze({ key: 'GOOGLE_PLACES_API_KEY', source: 'gcp', secret: 'i-um-staging-google-places-api-key', fallback: 'GOOGLE_MAPS_API_KEY' }),
    Object.freeze({ key: 'GOOGLE_ROUTES_API_KEY', source: 'gcp', secret: 'i-um-staging-google-routes-api-key', fallback: 'GOOGLE_MAPS_API_KEY' }),
    Object.freeze({ key: 'OPENAI_API_KEY', source: 'gcp', secret: 'i-um-staging-openai-api-key' }),
  ]),
});
