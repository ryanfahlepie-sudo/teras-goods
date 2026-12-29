import assert from 'node:assert/strict';
import test from 'node:test';
import { createQuote } from '../../../lib/orders.ts';
import { GET } from './route.ts';

const read = (code: string | null, address = '10.1.0.1') => GET(new Request(
  `http://localhost:3000/api/quote${code === null ? '' : `?code=${encodeURIComponent(code)}`}`,
  { headers: { 'x-real-ip': address } },
));

test('T10: the price of a quote code is read back from the server, field for field', async () => {
  const quote = createQuote([{ productId: 'stoneware-mug', quantity: 2 }], 'Bandung');
  const response = await read(quote.quoteCode);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), quote);
});

test('T10, T5: an unknown, changed or expired code gets no price', async () => {
  const { quoteCode } = createQuote([{ productId: 'filters', quantity: 1 }], 'Bandung');
  const old = createQuote([{ productId: 'filters', quantity: 1 }], 'Bandung', Date.now() - 16 * 60_000);
  for (const [code, error] of [[null, 'invalid_quote'], [`${quoteCode}x`, 'invalid_quote'],
    [old.quoteCode, 'expired_quote']] as const) {
    const response = await read(code);
    assert.equal(response.status, 400);
    const body = await response.json();
    assert.equal(body.error, error);
    assert.equal(body.total, undefined);
  }
});

test('T9: reading quotes is limited too', async () => {
  let last = 200;
  for (let count = 0; count <= 60; count += 1) last = (await read('nope', '192.0.2.9')).status;
  assert.equal(last, 429);
});
