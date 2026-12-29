import assert from 'node:assert/strict';
import test from 'node:test';
import { createRateLimit } from './rateLimit.ts';

const from = (address: string) => new Request('http://localhost/', { headers: { 'x-real-ip': address } });

test('T9: a new minute lets the address in again', () => {
  const limit = createRateLimit();
  for (let count = 0; count < 60; count += 1) assert.equal(limit(from('a'), 0), 0);
  assert.equal(limit(from('a'), 30_000), 30);
  assert.equal(limit(from('a'), 59_999), 1);
  assert.equal(limit(from('a'), 60_000), 0);
});

test('T9: the memory is bounded: a new address is refused while 10,000 are being counted', () => {
  const limit = createRateLimit();
  for (let count = 0; count < 10_000; count += 1) assert.equal(limit(from(String(count)), 0), 0);
  assert.equal(limit(from('one-more'), 0), 60);
  assert.equal(limit(from('one-more'), 60_000), 0);
});
