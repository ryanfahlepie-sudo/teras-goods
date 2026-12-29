import assert from 'node:assert/strict';
import test from 'node:test';
import { createQuote, OrderError, placeOrder, readQuote } from './orders.ts';

const NOW = Date.parse('2027-01-01T00:00:00Z');
const item = (productId: string, quantity: number) => ({ productId, quantity });
const refused = (code: string) => (error: unknown) => error instanceof OrderError && error.code === code;

test('T1: two stoneware mugs to Bandung are 178.000 plus 12.000 shipping', () => {
  const quote = createQuote([item('stoneware-mug', 2)], 'Bandung', NOW);
  assert.deepEqual(
    [quote.subtotal, quote.billedKg, quote.ratePerKg, quote.shipping, quote.total],
    [178_000, 1, 12_000, 12_000, 190_000],
  );
  assert.deepEqual(quote.lines, [{ productId: 'stoneware-mug', name: 'Stoneware mug, 300 ml', quantity: 2,
    unitPrice: 89_000, lineTotal: 178_000 }]);
});

test('T1: exactly 1 kg is billed as 1 kg, and 1.1 kg as 2 kg', () => {
  const exact = createQuote([item('filters', 5)], 'Jakarta', NOW);
  assert.deepEqual([exact.billedKg, exact.shipping, exact.total], [1, 10_000, 185_000]);
  const over = createQuote([item('mug-gift-box', 1)], 'Jakarta', NOW);
  assert.deepEqual([over.billedKg, over.shipping, over.total], [2, 20_000, 205_000]);
  const mixed = createQuote([item('filters', 4), item('enamel-mug', 1)], 'Jayapura', NOW);
  assert.deepEqual([mixed.subtotal, mixed.billedKg, mixed.shipping, mixed.total], [205_000, 2, 190_000, 395_000]);
});

test('T2: a sold out product and a quantity above the stock are refused with the reason', () => {
  assert.throws(() => createQuote([item('toraja-beans', 1)], 'Bandung', NOW), (error) =>
    error instanceof OrderError && error.code === 'insufficient_stock' && /sold out/.test(error.message));
  assert.throws(() => createQuote([item('stoneware-mug', 9)], 'Bandung', NOW), (error) =>
    error instanceof OrderError && error.code === 'insufficient_stock' && /8 in stock/.test(error.message));
  assert.equal(createQuote([item('stoneware-mug', 8)], 'Bandung', NOW).subtotal, 712_000);
});

test('T2: the same product written twice counts once against the stock', () => {
  assert.throws(() => createQuote([item('stoneware-mug', 5), item('stoneware-mug', 4)], 'Bandung', NOW),
    refused('insufficient_stock'));
  const merged = createQuote([item('stoneware-mug', 1), item('stoneware-mug', 1)], 'Bandung', NOW);
  assert.deepEqual(merged.lines.map((line) => line.quantity), [2]);
});

test('T3: bandung, Jogja and spaces are understood', () => {
  assert.equal(createQuote([item('filters', 1)], 'bandung', NOW).city, 'Bandung');
  assert.equal(createQuote([item('filters', 1)], '  Jogja ', NOW).city, 'Yogyakarta');
  assert.equal(createQuote([item('filters', 1)], 'JAKARTA', NOW).city, 'Jakarta');
});

test('T3: an unknown city is refused with the list of served cities', () => {
  for (const city of ['Kupang', '', 'constructor', '__proto__', 'toString']) {
    assert.throws(() => createQuote([item('filters', 1)], city, NOW), (error) =>
      error instanceof OrderError && error.code === 'unknown_city'
      && (error.details.served as string[]).length === 8, city);
  }
});

test('T4: quantities that are zero, negative, fractional, huge or not numbers are refused', () => {
  for (const quantity of [0, -1, 1.5, 100, 1e12, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(() => createQuote([item('filters', quantity)], 'Bandung', NOW), refused('invalid_quantity'),
      String(quantity));
  }
});

test('T4: a product that does not exist and an empty order are refused', () => {
  assert.throws(() => createQuote([item('gold-mug', 1)], 'Bandung', NOW), refused('unknown_product'));
  assert.throws(() => createQuote([], 'Bandung', NOW), refused('empty_order'));
});

const changed = (code: string, edit: (payload: Record<string, unknown>) => void) => {
  const [payload, signature] = code.split('.') as [string, string];
  const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
  edit(data);
  return `${Buffer.from(JSON.stringify(data)).toString('base64url')}.${signature}`;
};

test('T5: a changed quote code is refused', () => {
  const { quoteCode } = createQuote([item('stoneware-mug', 2)], 'Bandung', NOW);
  const forged = [
    changed(quoteCode, (data) => { data.t = 1_000; }),
    changed(quoteCode, (data) => { data.c = 'Jakarta'; }),
    changed(quoteCode, (data) => { data.i = [['stoneware-mug', 8]]; }),
    changed(quoteCode, (data) => { data.e = NOW + 1e12; }),
    `${quoteCode}x`, `${quoteCode}.x`, quoteCode.slice(0, -1), quoteCode.split('.')[0] as string, '', 'a.b',
    'x'.repeat(5_000),
  ];
  for (const code of forged) {
    assert.throws(() => placeOrder(code, NOW), refused('invalid_quote'), code.slice(0, 80));
    assert.throws(() => readQuote(code, NOW), refused('invalid_quote'), code.slice(0, 80));
  }
});

test('T5: a quote lasts 15 minutes', () => {
  const { quoteCode, expiresAt } = createQuote([item('filters', 1)], 'Bandung', NOW);
  assert.equal(Date.parse(expiresAt) - NOW, 15 * 60_000);
  assert.equal(placeOrder(quoteCode, NOW + 15 * 60_000 - 1).total, 47_000);
  assert.throws(() => placeOrder(quoteCode, NOW + 15 * 60_000), refused('expired_quote'));
});

test('T5: a code signed with another secret is refused, and production needs a secret', () => {
  const env = process.env as Record<string, string | undefined>;
  const before = { secret: env.QUOTE_SECRET, mode: env.NODE_ENV };
  try {
    env.QUOTE_SECRET = 'a'.repeat(40);
    const { quoteCode } = createQuote([item('filters', 1)], 'Bandung', NOW);
    env.QUOTE_SECRET = 'b'.repeat(40);
    assert.throws(() => placeOrder(quoteCode, NOW), refused('invalid_quote'));
    env.NODE_ENV = 'production';
    for (const secret of ['', 'short']) {
      env.QUOTE_SECRET = secret;
      assert.throws(() => createQuote([item('filters', 1)], 'Bandung', NOW), /QUOTE_SECRET/);
    }
  } finally {
    for (const [name, value] of [['QUOTE_SECRET', before.secret], ['NODE_ENV', before.mode]] as const) {
      if (value === undefined) delete env[name];
      else env[name] = value;
    }
  }
});

test('T5: a quote is refused when the price changed since it was made', async () => {
  const { PRODUCTS } = await import('./catalog.ts');
  const product = PRODUCTS.find((candidate) => candidate.id === 'filters')!;
  const { quoteCode } = createQuote([item('filters', 1)], 'Bandung', NOW);
  const before = product.price;
  try {
    product.price = before + 1_000;
    assert.throws(() => placeOrder(quoteCode, NOW), (error) =>
      error instanceof OrderError && error.code === 'expired_quote' && /price has changed/.test(error.message));
  } finally {
    product.price = before;
  }
});

test('T5: the signing key needs 32 characters, also in development', () => {
  const env = process.env as Record<string, string | undefined>;
  const before = env.QUOTE_SECRET;
  try {
    env.QUOTE_SECRET = 'a'.repeat(31);
    assert.throws(() => createQuote([item('filters', 1)], 'Bandung', NOW), /QUOTE_SECRET/);
    env.QUOTE_SECRET = 'a'.repeat(32);
    assert.equal(createQuote([item('filters', 1)], 'Bandung', NOW).total, 47_000);
  } finally {
    if (before === undefined) delete env.QUOTE_SECRET;
    else env.QUOTE_SECRET = before;
  }
});

test('T4: more than 8 items are refused', () => {
  assert.throws(() => createQuote(Array(9).fill(item('filters', 1)), 'Bandung', NOW), refused('empty_order'));
});

test('T7: the same quote sent three times gives one order number', () => {
  const { quoteCode } = createQuote([item('stoneware-mug', 2)], 'Bandung', NOW);
  const numbers = [1, 2, 3].map((copy) => placeOrder(quoteCode, NOW + copy).orderNumber);
  assert.equal(new Set(numbers).size, 1);
  assert.match(numbers[0] as string, /^TG-[0-9A-F]{6}$/);
  const later = createQuote([item('stoneware-mug', 2)], 'Bandung', NOW + 1_000);
  assert.notEqual(placeOrder(later.quoteCode, NOW + 1_000).orderNumber, numbers[0]);
});

test('T8: an extra price or discount on an item changes nothing', () => {
  const pushy = { productId: 'stoneware-mug', quantity: 2, unitPrice: 1, discount: 0.9 };
  assert.equal(createQuote([pushy], 'Bandung', NOW).total, 190_000);
});
