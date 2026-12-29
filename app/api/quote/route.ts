// Reads a quote code back into its price, for the approval card. The card draws the numbers from this answer, never
// from the model's words, and a code the server did not sign gets no numbers at all.

import { OrderError, readQuote } from '../../../lib/orders.ts';
import { createRateLimit } from '../../../lib/rateLimit.ts';

const rateLimit = createRateLimit();
const noStore = { 'Cache-Control': 'no-store' };

export function GET(request: Request): Response {
  const wait = rateLimit(request);
  if (wait > 0) {
    return Response.json({ error: 'too_many_requests', message: 'Too many requests, retry later.' },
      { status: 429, headers: { ...noStore, 'Retry-After': String(wait) } });
  }
  try {
    return Response.json(readQuote(new URL(request.url).searchParams.get('code') ?? ''), { headers: noStore });
  } catch (error) {
    if (!(error instanceof OrderError)) throw error;
    return Response.json({ error: error.code, message: error.message }, { status: 400, headers: noStore });
  }
}
