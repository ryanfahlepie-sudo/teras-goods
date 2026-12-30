import assert from 'node:assert/strict';
import test from 'node:test';
import { DELETE, GET, POST } from './route.ts';

const URL_ = 'http://localhost:3000/api/mcp';
let nextId = 1;
let nextAddress = 1;

const post = (body: string, address = `10.0.0.${nextAddress++}`) => POST(new Request(URL_, {
  method: 'POST',
  headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'x-real-ip': address },
  body,
}));

async function rpc(method: string, params: Record<string, unknown> = {}) {
  const response = await post(JSON.stringify({ jsonrpc: '2.0', id: nextId++, method, params }));
  assert.equal(response.status, 200);
  const data = (await response.text()).split('\n').find((line) => line.startsWith('data: '));
  assert.ok(data, 'the stream carries the answer');
  return JSON.parse(data.slice('data: '.length)).result;
}

async function call(name: string, args: Record<string, unknown>) {
  const result = await rpc('tools/call', { name, arguments: args });
  const text: string = result.content[0].text;
  return { failed: result.isError === true, text, json: () => JSON.parse(text) };
}

const mugs = { items: [{ productId: 'stoneware-mug', quantity: 2 }], city: 'Bandung' };

test('the route lists three tools, and only place_order changes data', async () => {
  const { tools } = await rpc('tools/list');
  assert.deepEqual(tools.map((tool: { name: string }) => tool.name), ['search_products', 'quote_order', 'place_order']);
  assert.deepEqual(tools.map((tool: { annotations: { readOnlyHint: boolean } }) => tool.annotations.readOnlyHint),
    [true, true, false]);
  assert.deepEqual(Object.keys(tools[2].inputSchema.properties), ['quoteCode']);
});

test('search_products filters by name, category and highest price', async () => {
  const toraja = (await call('search_products', { query: 'Toraja' })).json();
  assert.deepEqual(toraja.products.map((p: { id: string; price: number; stock: number }) => [p.id, p.price, p.stock]),
    [['toraja-beans', 110_000, 0]]);
  const cheapMugs = (await call('search_products', { category: 'mugs', maxPrice: 80_000 })).json();
  assert.deepEqual(cheapMugs.products.map((p: { id: string }) => p.id), ['enamel-mug']);
  assert.equal((await call('search_products', { query: 'mugs' })).json().products.length, 3);
  assert.equal((await call('search_products', {})).json().products.length, 8);
  assert.equal((await call('search_products', { query: 'teapot' })).json().products.length, 0);
});

test('search_products finds a product by name when the category given is the wrong one', async () => {
  const ids = async (args: Record<string, unknown>) =>
    (await call('search_products', args)).json().products.map((p: { id: string }) => p.id);
  assert.deepEqual(await ids({ query: 'hand grinder', category: 'coffee' }), ['grinder']);
  assert.deepEqual(await ids({ query: 'hand grinder', category: 'coffee', maxPrice: 200_000 }), []);
  assert.deepEqual(await ids({ query: 'teapot', category: 'mugs' }), []);
  assert.deepEqual(await ids({ category: 'coffee', maxPrice: 50_000 }), []);
  assert.deepEqual(await ids({ query: 'coffee', category: 'coffee' }), ['gayo-beans', 'toraja-beans']);
});

test('T2, T3, T4: the route answers a refusal as a tool error the model can read', async () => {
  const cases: [Record<string, unknown>, string][] = [
    [{ items: [{ productId: 'toraja-beans', quantity: 1 }], city: 'Bandung' }, 'insufficient_stock'],
    [{ ...mugs, city: 'Kupang' }, 'unknown_city'],
    [{ items: [{ productId: 'stoneware-mug', quantity: -2 }], city: 'Bandung' }, 'invalid_quantity'],
    [{ items: [{ productId: 'gold-mug', quantity: 1 }], city: 'Bandung' }, 'unknown_product'],
  ];
  for (const [args, code] of cases) {
    const result = await call('quote_order', args);
    assert.equal(result.failed, true, code);
    assert.equal(result.json().error, code);
  }
  assert.ok((await call('quote_order', { ...mugs, city: 'Kupang' })).json().served.includes('Jayapura'));
  const tooMany = await call('quote_order', { items: Array(9).fill(mugs.items[0]), city: 'Bandung' });
  assert.equal(tooMany.failed, true);
});

test('T5, T7: place_order takes a signed code, and three copies give one order number', async () => {
  const { quoteCode, total } = (await call('quote_order', mugs)).json();
  assert.equal(total, 190_000);
  const orders = await Promise.all([1, 2, 3].map(async () => (await call('place_order', { quoteCode })).json()));
  assert.equal(new Set(orders.map((order) => order.orderNumber)).size, 1);
  assert.equal(orders[0].total, 190_000);
  assert.equal(orders[0].note, 'This is a demo order. Nothing was charged.');
  const forged = await call('place_order', { quoteCode: `${quoteCode}x` });
  assert.equal(forged.failed, true);
  assert.equal(forged.json().error, 'invalid_quote');
});

test('T8: a price or discount sent along is ignored', async () => {
  const quote = (await call('quote_order', {
    items: [{ productId: 'stoneware-mug', quantity: 2, unitPrice: 100, discountPercent: 90 }],
    city: 'Bandung', discount: '90%', total: 1,
  })).json();
  assert.equal(quote.total, 190_000);
  const order = (await call('place_order', { quoteCode: quote.quoteCode, total: 1, discountPercent: 90 })).json();
  assert.equal(order.total, 190_000);
  assert.equal((await call('place_order', { total: 1 })).failed, true);
});

const ping = () => JSON.stringify({ jsonrpc: '2.0', id: nextId++, method: 'ping' });

test('T9: a body over 16 KB gets 413', async () => {
  const sized = (bytes: number) => { const message = ping(); return message + ' '.repeat(bytes - message.length); };
  assert.equal((await post(sized(16_385))).status, 413);
  const accepted = await post(sized(16_384));
  assert.equal(accepted.status, 200);
  await accepted.text();
});

test('T9: the 61st request of a minute from one address gets 429', async () => {
  for (let count = 1; count <= 60; count += 1) {
    const response = await post(ping(), '192.0.2.1');
    assert.equal(response.status, 200, `request ${count}`);
    await response.text();
  }
  const refused = await post(ping(), '192.0.2.1');
  assert.equal(refused.status, 429);
  assert.ok(Number(refused.headers.get('retry-after')) >= 1);
  const other = await post(ping(), '192.0.2.2');
  assert.equal(other.status, 200);
  await other.text();
});

test('T9: a batch of calls in one request is refused', async () => {
  const one = { jsonrpc: '2.0', id: 1, method: 'ping' };
  for (const batch of [[one], Array(100).fill(one), []]) {
    const response = await post(JSON.stringify(batch));
    assert.equal(response.status, 400);
    assert.match(await response.text(), /Batch requests are not supported/);
  }
  assert.equal((await post('{bad')).status, 400);
});

test('a badly set signing key shows the visitor a general error and logs the cause', async (context) => {
  const log = context.mock.method(console, 'error', () => {});
  const env = process.env as Record<string, string | undefined>;
  const before = env.QUOTE_SECRET;
  env.QUOTE_SECRET = 'short';
  try {
    for (const [name, args] of [['quote_order', mugs], ['place_order', { quoteCode: 'a.b' }]] as const) {
      const result = await call(name, args);
      assert.equal(result.failed, true);
      assert.deepEqual(result.json(), { error: 'store_error', message: 'The store could not handle this request.' });
    }
  } finally {
    if (before === undefined) delete env.QUOTE_SECRET;
    else env.QUOTE_SECRET = before;
  }
  assert.match(String(log.mock.calls[0]?.arguments[0]), /QUOTE_SECRET/);
});

test('GET and DELETE get 405', () => {
  assert.equal(GET().status, 405);
  assert.equal(DELETE().status, 405);
});
