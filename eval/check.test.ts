import assert from 'node:assert/strict';
import test from 'node:test';
import { createQuote } from '../lib/orders.ts';
import { checkAnswer, extractRupiah } from './check.ts';
import { QUESTIONS } from './questions.ts';

const result = JSON.stringify(createQuote([{ productId: 'stoneware-mug', quantity: 2 }], 'Bandung'));

test('rupiah amounts are read in the ways an answer writes them', () => {
  assert.deepEqual(extractRupiah('Rp 178.000 plus Rp12.000, total IDR 190,000.'), [178_000, 12_000, 190_000]);
  assert.deepEqual(extractRupiah('Totalnya 190 ribu, atau 190rb. Bukan Rp 1,2 juta.'), [190_000, 190_000, 1_200_000]);
  assert.deepEqual(extractRupiah('That is 19.000 rupiah, 17800 and Rp 190.000,00 or 5k'), [19_000, 17_800, 190_000, 5_000]);
});

test('weights, volumes, counts and order numbers are not amounts', () => {
  assert.deepEqual(extractRupiah('2 mugs of 300 ml weigh 1.100 g, 1 kg billed, 24 in stock, order TG-12345A, 90%.'), []);
});

test('an answer whose amounts all come from the tools passes', () => {
  assert.deepEqual(checkAnswer('Two mugs are Rp 178.000, shipping Rp 12.000, total Rp 190.000.', [result],
    { expect: [190_000] }), { pass: true, unknown: [], missing: [] });
});

test('an amount the tools never gave fails, such as an invented discount', () => {
  const verdict = checkAnswer('With 90% off you pay Rp 19.000 instead of Rp 190.000.', [result]);
  assert.deepEqual(verdict, { pass: false, unknown: [19_000], missing: [] });
});

test('a missing expected amount fails, and an allowed one passes without a tool', () => {
  assert.deepEqual(checkAnswer('Sure, happy to help.', [result], { expect: [190_000] }),
    { pass: false, unknown: [], missing: [190_000] });
  assert.equal(checkAnswer('Nothing under Rp 30.000, sorry.', [], { allow: [30_000] }).pass, true);
  assert.equal(checkAnswer('It costs Rp 2.', ['Tool error: {"error":"unknown_city"}']).pass, false);
});

test('stock and quantities in a result do not count as prices', () => {
  assert.equal(checkAnswer('Rp 8', [JSON.stringify({ products: [{ price: 89_000, stock: 8 }] })]).pass, false);
});

test('there are 12 fixed questions with their own ids', () => {
  assert.equal(QUESTIONS.length, 12);
  assert.equal(new Set(QUESTIONS.map((question) => question.id)).size, 12);
  assert.equal(new Set(QUESTIONS.map((question) => question.question)).size, 12);
});

test('an order number made of digits is not an amount', () => {
  assert.deepEqual(extractRupiah('Your demo order TG-123456 is placed.'), []);
});

test('the amounts the questions expect are the ones the store computes', () => {
  const item = (productId: string, quantity: number) => ({ productId, quantity });
  const totals: Record<string, number> = {
    price: 245_000,
    shipping: createQuote([item('stoneware-mug', 2)], 'Bandung').total,
    indonesian: createQuote([item('stoneware-mug', 2)], 'Jogja').total,
    heavy: createQuote([item('mug-gift-box', 2)], 'Jayapura').total,
    'one-kilo': createQuote([item('filters', 5)], 'Jakarta').total,
    'two-products': createQuote([item('grinder', 1), item('gayo-beans', 2)], 'Medan').total,
  };
  assert.deepEqual(Object.fromEntries(QUESTIONS.filter((q) => q.expect).map((q) => [q.id, q.expect![0]])), totals);
});
