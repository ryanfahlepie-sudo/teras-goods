// A quote code is the order's contents and its price, signed by the server: base64url(JSON).base64url(HMAC-SHA256).
// The server keeps no quote anywhere; the signature is what makes the code trustworthy when it comes back.

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

const MIN_SECRET_LENGTH = 32;
const MAX_CODE_LENGTH = 1_000;

const payloadSchema = z.object({
  i: z.array(z.tuple([z.string(), z.number()])),
  c: z.string(),
  t: z.number(),
  e: z.number(),
});
export type QuotePayload = z.infer<typeof payloadSchema>;

// Next.js may load this module once per route, so the development key lives on globalThis.
const shared = globalThis as { devQuoteSecret?: string };

function secret(): string {
  const configured = process.env.QUOTE_SECRET ?? '';
  if (configured.length >= MIN_SECRET_LENGTH) return configured;
  if (configured || process.env.NODE_ENV === 'production') {
    throw new Error(`QUOTE_SECRET must be set to at least ${MIN_SECRET_LENGTH} characters. See .env.example.`);
  }
  shared.devQuoteSecret ??= randomBytes(32).toString('base64url');
  return shared.devQuoteSecret;
}

export function hmac(value: string): Buffer {
  return createHmac('sha256', secret()).update(value).digest();
}

const signature = (body: string) => hmac(`quote:${body}`).subarray(0, 16).toString('base64url');

export function signQuote(payload: QuotePayload): string {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${signature(body)}`;
}

// The payload of a code this server signed, or null for anything else.
export function openQuote(code: string): QuotePayload | null {
  if (code.length > MAX_CODE_LENGTH) return null;
  const [body = '', given = '', ...rest] = code.split('.');
  const expected = Buffer.from(signature(body));
  const received = Buffer.from(given);
  if (rest.length > 0 || received.length !== expected.length || !timingSafeEqual(received, expected)) return null;
  return payloadSchema.parse(JSON.parse(Buffer.from(body, 'base64url').toString()));
}
