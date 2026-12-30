// The store's MCP server. It is stateless: each POST gets a new server and transport. Anyone can call it without the
// page, so every check lives here or in lib/orders.ts, not in the chat.

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { z } from 'zod';
import { CATEGORIES, searchProducts } from '../../../lib/catalog.ts';
import { createQuote, MAX_ITEMS, OrderError, placeOrder } from '../../../lib/orders.ts';
import { createRateLimit } from '../../../lib/rateLimit.ts';

const MAX_BODY_BYTES = 16_384;
const READ_ONLY = { readOnlyHint: true, openWorldHint: false };
const rateLimit = createRateLimit();

const answer = (value: unknown, isError = false) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(value) }], isError,
});

// A refusal is a result the model reads and can act on, such as the list of served cities. Anything else, such as a
// badly set QUOTE_SECRET, goes to the server's log, and the caller learns only that the store failed.
function refusable(run: () => unknown) {
  try {
    return answer(run());
  } catch (error) {
    if (error instanceof OrderError) return answer({ error: error.code, message: error.message, ...error.details }, true);
    console.error(error);
    return answer({ error: 'store_error', message: 'The store could not handle this request.' }, true);
  }
}

function storeServer(): McpServer {
  const server = new McpServer({ name: 'teras-goods', version: '0.1.0' });
  server.registerTool('search_products', {
    title: 'Search the store',
    description: 'Find products by words in their English name, by category or by highest price. If no '
      + 'product in the category matches the words, the category is ignored. Returns ids, prices in rupiah and '
      + 'stock. With no arguments it lists every product. A product with stock 0 is sold out.',
    inputSchema: {
      query: z.string().max(100).optional(),
      category: z.enum(CATEGORIES).optional(),
      maxPrice: z.number().positive().optional().describe('Highest price of one item, in rupiah.'),
    },
    annotations: READ_ONLY,
  }, async (search) => answer({
    products: searchProducts(search).map(({ id, name, category, price, stock }) => ({ id, name, category, price, stock })),
  }));
  server.registerTool('quote_order', {
    title: 'Price an order',
    description: 'The only source of totals and shipping costs. Give product ids from search_products, quantities and '
      + 'the city. Returns the price breakdown and a quoteCode that is valid for 15 minutes.',
    inputSchema: {
      items: z.array(z.object({ productId: z.string().max(60), quantity: z.number() })).min(1).max(MAX_ITEMS),
      city: z.string().max(60),
    },
    annotations: READ_ONLY,
  }, async ({ items, city }) => refusable(() => createQuote(items, city)));
  server.registerTool('place_order', {
    title: 'Place the order',
    description: 'Place a demo order for a quote. Takes only the quoteCode from quote_order, copied exactly. '
      + 'Nothing is charged.',
    inputSchema: { quoteCode: z.string().max(1_000) },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async ({ quoteCode }) => refusable(() => placeOrder(quoteCode)));
  return server;
}

const rpcError = (status: number, message: string, headers?: Record<string, string>) =>
  Response.json({ jsonrpc: '2.0', id: null, error: { code: -32000, message } }, { status, headers });

// The body as text, or null once it passes the limit, whatever length the request declares.
async function readBody(request: Request): Promise<string | null> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of request.body ?? []) {
    size += chunk.byteLength;
    if (size > MAX_BODY_BYTES) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString();
}

export async function POST(request: Request): Promise<Response> {
  const wait = rateLimit(request);
  if (wait > 0) return rpcError(429, 'Too many requests, retry later.', { 'Retry-After': String(wait) });
  const body = await readBody(request);
  if (body === null) return rpcError(413, 'Request body too large.');
  let message: unknown;
  try {
    message = JSON.parse(body);
  } catch {
    return rpcError(400, 'The body is not JSON.');
  }
  // A batch would carry many calls through one count of the limit. MCP clients send one message per request.
  if (Array.isArray(message)) return rpcError(400, 'Batch requests are not supported.');
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  await storeServer().connect(transport);
  return transport.handleRequest(request, { parsedBody: message });
}

// A stateless server has no stream to open and no session to end.
export function GET(): Response {
  return Response.json({ error: 'Method not allowed' }, { status: 405, headers: { Allow: 'POST' } });
}

export const DELETE = GET;
