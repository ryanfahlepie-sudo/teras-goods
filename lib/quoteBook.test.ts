import assert from 'node:assert/strict';
import test from 'node:test';
import { createQuote, placeOrder } from './orders.ts';
import { CARD_TIMEOUT_MS, createQuoteBook, keepingQuotes } from './quoteBook.ts';
import { QUOTE_LIFETIME_MS } from './quoteShape.ts';

const quote = () => createQuote([{ productId: 'stoneware-mug', quantity: 2 }], 'Bandung');
const tabStorage = () => {
  const values = new Map<string, string>();
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
};

test('a code the page was never given has no price and cannot be approved', () => {
  const book = createQuoteBook(tabStorage());
  const { quoteCode } = quote();
  for (const code of [quoteCode, 'x', '', undefined, 5, '__proto__', 'constructor']) {
    assert.equal(book.find(code), undefined);
    assert.equal(book.canApprove(code), false);
  }
});

test('a kept quote can be approved only while it outlasts the card', () => {
  let time = 1_000_000;
  const book = createQuoteBook(tabStorage(), () => time);
  const made = quote();
  assert.equal(book.keep('quote_order', {}, JSON.stringify(made)), JSON.stringify(made));
  assert.deepEqual(book.find(made.quoteCode), made);
  const lastMoment = QUOTE_LIFETIME_MS - CARD_TIMEOUT_MS - 60_000;
  time += lastMoment - 1;
  assert.equal(book.canApprove(made.quoteCode), true);
  time += 1;
  assert.equal(book.canApprove(made.quoteCode), false);
  assert.deepEqual(book.find(made.quoteCode), made, 'an old card can still show its price');
});

test('quotes survive a reload, and a stored entry of the wrong shape is ignored', () => {
  const storage = tabStorage();
  const made = quote();
  createQuoteBook(storage).keep('quote_order', {}, JSON.stringify(made));
  assert.equal(createQuoteBook(storage).canApprove(made.quoteCode), true);
  const [key, stored] = ['teras-goods:quotes', JSON.parse(storage.getItem('teras-goods:quotes')!)];
  stored[made.quoteCode].quote.total = 'free';
  storage.setItem(key, JSON.stringify(stored));
  assert.equal(createQuoteBook(storage).find(made.quoteCode), undefined);
  for (const broken of ['{', 'null', '[]', '7']) {
    storage.setItem(key, broken);
    assert.equal(createQuoteBook(storage).find(made.quoteCode), undefined, broken);
  }
});

test('an order and its number survive a reload', () => {
  const storage = tabStorage();
  const made = quote();
  const book = createQuoteBook(storage);
  book.keep('quote_order', {}, JSON.stringify(made));
  const order = placeOrder(made.quoteCode);
  book.keep('place_order', { quoteCode: made.quoteCode }, JSON.stringify(order));
  assert.equal(createQuoteBook(storage).orderedAs(made.quoteCode), order.orderNumber);
});

test('a stored entry under another code, or of the wrong shape, does not hide the good ones', () => {
  const storage = tabStorage();
  const made = quote();
  createQuoteBook(storage).keep('quote_order', {}, JSON.stringify(made));
  const stored = JSON.parse(storage.getItem('teras-goods:quotes')!);
  storage.setItem('teras-goods:quotes', JSON.stringify({ broken: {}, other: stored[made.quoteCode], ...stored }));
  const book = createQuoteBook(storage);
  assert.equal(book.find('other'), undefined);
  assert.deepEqual(book.find(made.quoteCode), made);
});

test('a refusal or another tool\'s result is not kept, and storage that throws does not break the chat', () => {
  const full = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('full'); } };
  const book = createQuoteBook(full);
  const made = quote();
  book.keep('quote_order', {}, 'Tool error: {"error":"unknown_city"}');
  book.keep('search_products', {}, JSON.stringify(made));
  assert.equal(book.find(made.quoteCode), undefined);
  book.keep('quote_order', {}, JSON.stringify(made));
  assert.equal(book.canApprove(made.quoteCode), true);
});

test('a second order with one quote code says it is the same order', async () => {
  const book = createQuoteBook(tabStorage());
  const made = quote();
  const source = keepingQuotes({
    listTools: async () => [],
    callTool: async (name) => JSON.stringify(name === 'quote_order' ? made : placeOrder(made.quoteCode)),
  }, book);
  await source.callTool('quote_order', {});
  const first = JSON.parse(await source.callTool('place_order', { quoteCode: made.quoteCode }) as string);
  assert.equal(first.sameOrderAsBefore, undefined);
  assert.equal(book.orderedAs(made.quoteCode), first.orderNumber);
  const second = JSON.parse(await source.callTool('place_order', { quoteCode: made.quoteCode }) as string);
  assert.equal(second.orderNumber, first.orderNumber);
  assert.match(second.sameOrderAsBefore, /No second order was placed/);
});
