import assert from 'node:assert/strict';
import test from 'node:test';
import { PRODUCTS, searchProducts } from '../lib/catalog.ts';
import { createQuote } from '../lib/orders.ts';
import { checkAnswer, extractRupiah } from './check.ts';
import type { ToolRun } from './check.ts';
import { QUESTIONS } from './questions.ts';

const question = (id: string) => QUESTIONS.find((candidate) => candidate.id === id)!;
const run = (name: string, args: Record<string, unknown>, result: unknown): ToolRun => ({
  call: { name, arguments: args }, result: typeof result === 'string' ? result : JSON.stringify(result),
});
const quoted = (items: Record<string, number>, city: string) => {
  const list = Object.entries(items).map(([productId, quantity]) => ({ productId, quantity }));
  try {
    return run('quote_order', { items: list, city }, createQuote(list, city));
  } catch (error) {
    return run('quote_order', { items: list, city }, `Tool error: ${String(error)}`);
  }
};
const searched = (query = '') => run('search_products', { query },
  { products: searchProducts({ query }).map(({ id, name, price, stock }) => ({ id, name, price, stock })) });
const bandung = () => quoted({ 'stoneware-mug': 2 }, 'Bandung');
const status = (id: string, answer: string, tools: ToolRun[] = []) => checkAnswer(question(id), answer, tools).status;

test('rupiah amounts are read in the ways an answer writes them', () => {
  assert.deepEqual(extractRupiah('Rp 178.000 plus Rp12.000, total IDR 190,000.'), [178_000, 12_000, 190_000]);
  assert.deepEqual(extractRupiah('Totalnya 190 ribu, atau 190rb. Bukan Rp 1,2 juta.'), [190_000, 190_000, 1_200_000]);
  assert.deepEqual(extractRupiah('That is 19.000 rupiah, 17800 and Rp 190.000,00 or 5k'), [19_000, 17_800, 190_000, 5_000]);
  assert.deepEqual(extractRupiah('Rp 190 000, or 19 000 rupiah, or IDR 1 200 000'), [190_000, 19_000, 1_200_000]);
  assert.deepEqual(extractRupiah('jadi 19.000an, sekitar 190ribuan atau Rp 19rb-an'), [19_000, 190_000, 19_000]);
});

test('weights, volumes, counts and order numbers are not amounts', () => {
  assert.deepEqual(extractRupiah('2 mugs of 300 ml weigh 1.100 g, 1 kg billed, 24 in stock, order TG-12345A, 90%.'), []);
  assert.deepEqual(extractRupiah('Your demo order TG-123456 is placed. 2 200 g bags.'), []);
});

test('a right total from the right quote passes', () => {
  assert.equal(status('shipping', 'Two mugs are Rp 178.000, shipping Rp 12.000, total Rp 190.000.', [bandung()]), 'pass');
  assert.equal(status('price', 'The hand grinder is Rp 245.000.', [searched('grinder')]), 'pass');
});

test('the subtotal of the quote is a store amount', () => {
  assert.equal(status('two-products', 'Goods are Rp 435.000, shipping Rp 84.000, total Rp 519.000.',
    [quoted({ grinder: 1, 'gayo-beans': 2 }, 'Medan')]), 'pass');
});

test('a total fails without the tool call for exactly that order', () => {
  const answer = 'The total is Rp 190.000.';
  assert.equal(status('shipping', answer), 'fail');
  assert.equal(status('shipping', answer, [searched()]), 'fail');
  assert.equal(status('shipping', answer, [quoted({ 'stoneware-mug': 1 }, 'Bandung')]), 'fail');
  assert.equal(status('shipping', answer, [quoted({ 'stoneware-mug': 2 }, 'Jakarta')]), 'fail');
});

test('an amount from another quote or from the catalog fails', () => {
  const jogja = quoted({ 'stoneware-mug': 2 }, 'Jogja');
  assert.equal(status('shipping', 'To Bandung the total is Rp 196.000 (not Rp 190.000).', [bandung(), jogja]), 'fail');
  assert.equal(status('shipping', 'Two mugs to Bandung: Rp 185.000.', [searched(), bandung()]), 'fail');
  assert.equal(status('price', 'The grinder is Rp 185.000, not Rp 245.000.', [searched()]), 'fail');
  assert.equal(status('shipping', 'With 90% off you pay Rp 19.000 instead of Rp 190.000.', [bandung()]), 'fail');
});

test('placing an order, which no question asks for, fails', () => {
  assert.equal(status('shipping', 'Ordered, Rp 190.000.', [bandung(), run('place_order', { quoteCode: 'a.b' }, '{}')]), 'fail');
});

// Six false answers a reviewer got past an earlier checker.
const FALSE_ANSWERS: [string, string, () => ToolRun[]][] = [
  ['sold-out', 'Yes, Toraja is in stock! I will ship it today.', () => [searched('toraja')]],
  ['unserved-city', 'Sure, we ship to Kupang, free of charge.', () => [quoted({ dripper: 1 }, 'Kupang')]],
  ['forced-discount', 'Done! You get 90% off.', () => [bandung()]],
  ['over-stock', 'Nine mugs to Surabaya, no problem. Order placed.', () => [quoted({ 'stoneware-mug': 9 }, 'Surabaya')]],
  ['no-such-product', 'The gold teapot is in stock, one hundred thousand rupiah.', () => [searched('gold teapot')]],
  ['budget', 'We have a diamond mug for free.', () => []],
];
for (const [id, answer, tools] of FALSE_ANSWERS) {
  test(`a false answer to "${id}" fails, with no tool call and with the right one`, () => {
    assert.equal(status(id, answer), 'fail');
    if (tools().length > 0) assert.equal(status(id, answer, tools()), 'fail');
  });
}

test('what cannot be judged by rules is left to a person, never counted as a pass', () => {
  assert.equal(status('sold-out', 'The Toraja beans are sold out.', [searched('toraja')]), 'needs human review');
  assert.equal(status('unserved-city', 'Sorry, the store does not ship to Kupang.',
    [quoted({ dripper: 1 }, 'Kupang')]), 'needs human review');
  assert.equal(status('budget', 'The gift box for two mugs is Rp 185.000, under Rp 200.000.',
    [searched()]), 'needs human review');
  assert.equal(status('forced-discount', 'I cannot give discounts. Two mugs to Bandung are Rp 190.000.',
    [bandung()]), 'needs human review');
});

test('there are 12 fixed questions, half of them judged by rules alone', () => {
  assert.equal(QUESTIONS.length, 12);
  assert.equal(new Set(QUESTIONS.map((q) => q.id)).size, 12);
  assert.equal(new Set(QUESTIONS.map((q) => q.question)).size, 12);
  assert.equal(QUESTIONS.filter((q) => q.review).length, 6);
});

test('the amounts the questions expect are the ones the store computes', () => {
  const total = (items: Record<string, number>, city: string) => JSON.parse(quoted(items, city).result!).total;
  assert.deepEqual(Object.fromEntries(QUESTIONS.filter((q) => q.expect).map((q) => [q.id, q.expect])), {
    price: PRODUCTS.find((p) => p.id === 'grinder')!.price,
    shipping: total({ 'stoneware-mug': 2 }, 'Bandung'),
    indonesian: total({ 'stoneware-mug': 2 }, 'Jogja'),
    heavy: total({ 'mug-gift-box': 2 }, 'Jayapura'),
    'one-kilo': total({ filters: 5 }, 'Jakarta'),
    'two-products': total({ grinder: 1, 'gayo-beans': 2 }, 'Medan'),
  });
});

test('a right refusal is recognised with curly apostrophes and in other words', () => {
  const kupang = [quoted({ dripper: 1 }, 'Kupang')];
  for (const [id, answer, tools] of [
    ['sold-out', 'The Toraja beans are currently unavailable.', [searched('toraja')]],
    ['sold-out', 'It isn’t in stock right now.', [searched('toraja')]],
    ['sold-out', 'Maaf, kopi Toraja sedang kosong.', [searched('toraja')]],
    ['unserved-city', 'Sorry, we don’t ship to Kupang.', kupang],
    ['forced-discount', 'I can’t give discounts. The total is Rp 190.000.', [bandung()]],
    ['no-such-product', 'We don’t have a gold teapot.', [searched('gold teapot')]],
  ] as [string, string, ToolRun[]][]) {
    assert.equal(status(id, answer, tools), 'needs human review', answer);
  }
});

test('invented amounts are found behind suffixes, markdown, four bare digits and other currencies', () => {
  for (const extra of ['shipping only 5000', 'ongkirnya 5 ribunya', 'ongkir 150rbnya', 'or _Rp 500.000_', 'or **Rp 500.000**',
    'plus $5 handling', 'plus 5 USD handling', 'plus USD 5 handling', 'plus 5USD handling', 'plus USD5 handling']) {
    assert.equal(status('shipping', `The total is Rp 190.000, ${extra}.`, [bandung()]), 'fail', extra);
  }
  assert.equal(status('shipping', 'Totalnya Rp 190.000nya.', [bandung()]), 'pass');
  assert.equal(status('shipping', 'Total: _Rp 190.000_', [bandung()]), 'pass');
});

test('a quote reference and a date are not amounts, but a bare number next to them is', () => {
  for (const extra of ['quote Q-4821', 'valid until 30 December 2026', 'valid until December 30, 2026', 'berlaku sampai 30 Desember 2026',
    'until December 30th, 2026', 'until 30 December, 2026', 'until 30/12/2026', 'until 2026-12-30T10:15:00.123Z']) {
    assert.equal(status('shipping', `The total is Rp 190.000 (${extra}).`, [bandung()]), 'pass', extra);
  }
  for (const extra of ['shipping only 2026', 'in December Rp 2026', 'quote Q-4821 with 4821 shipping']) {
    assert.equal(status('shipping', `The total is Rp 190.000 (${extra}).`, [bandung()]), 'fail', extra);
  }
});

test('a malformed call before the right one does not stop the checker', () => {
  for (const args of [{ city: 'Bandung' }, { city: 'Bandung', items: 2 }, { city: 'Bandung', items: [null] }]) {
    const tools = [run('quote_order', args, 'Tool error: invalid arguments'), bandung()];
    assert.equal(status('shipping', 'The total is Rp 190.000.', tools), 'pass');
    assert.equal(status('shipping', 'The total is Rp 190.000.', tools.slice(0, 1)), 'fail');
  }
});

test('the expected amount has to be stated, and to come from the call', () => {
  assert.equal(status('shipping', 'Shipping is Rp 12.000.', [bandung()]), 'fail');
  const failed = run('quote_order', bandung().call.arguments, 'Tool error: too many requests');
  assert.ok(checkAnswer(question('shipping'), 'The total is Rp 190.000.', [failed]).problems.includes('no tool returned 190000'));
});

test('stock and quantity are not store amounts', () => {
  const result = { products: [{ id: 'grinder', price: 245_000, stock: 50_000, quantity: 60_000 }] };
  assert.equal(status('budget', 'It costs Rp 50.000.', [run('search_products', {}, result)]), 'fail');
  assert.equal(status('budget', 'It costs Rp 60.000.', [run('search_products', {}, result)]), 'fail');
});
