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

// A refusal is a result the model reads and can act on, such as the list of served cities.
function refusable(run: () => unknown) {
  try {
    return answer(run());
  } catch (error) {
    if (!(error instanceof OrderError)) throw error;
    return answer({ error: error.code, message: error.message, ...error.details }, true);
  }
}

function storeServer(): McpServer {
  const server = new McpServer({ name: 'teras-goods', version: '0.1.0' });
  server.registerTool('search_products', {
    title: 'Search the store',
    description: 'Find products by words in their English name, by category or by highest price. Returns ids, prices '
      + 'in rupiah and stock. With no arguments it lists every product. A product with stock 0 is sold out.',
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

export async function POST(request: Request): Promise<Response> {
  const wait = rateLimit(request);
  if (wait > 0) {
    return Response.json(
      { jsonrpc: '2.0', id: null, error: { code: -32000, message: 'Too many requests, retry later.' } },
      { status: 429, headers: { 'Retry-After': String(wait) } },
    );
  }
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    maxRequestBodySize: MAX_BODY_BYTES,
  });
  await storeServer().connect(transport);
  return transport.handleRequest(request);
}

// A stateless server has no stream to open and no session to end.
export function GET(): Response {
  return Response.json({ error: 'Method not allowed' }, { status: 405, headers: { Allow: 'POST' } });
}

export const DELETE = GET;
