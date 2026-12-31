import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parse } from 'yaml';

const read = (relative) => readFileSync(new URL(relative, import.meta.url), 'utf8');

test('Go and TypeScript expose all fourteen OpenAPI currency codes', () => {
  const expected = 'AUD CAD CNY EUR GBP HKD JPY KRW PHP SGD THB TWD USD VND'.split(' ');
  const spec = parse(read('../openapi.yaml'));
  assert.deepEqual(spec.components.schemas.SupportedCurrency.enum.sort(), expected);
  const ts = read('../gen/ts/models/SupportedCurrency.ts');
  assert.deepEqual([...ts.matchAll(/'([A-Z]{3})'/g)].map((match) => match[1]).sort(), expected);
  const go = read('../../../apps/api/internal/openapi/server.gen.go');
  assert.deepEqual([...go.matchAll(/\bSupportedCurrency = "([A-Z]{3})"/g)].map((match) => match[1]).sort(), expected);
});
