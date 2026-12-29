import type { Order, Quote } from './quoteShape.ts';

export interface Item { productId: string; quantity: number }

export class OrderError extends Error {
  readonly code: string;
  readonly details: Record<string, unknown>;
  constructor(code: string, message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.code = code;
    this.details = details;
  }
}

export function createQuote(items: Item[], city: string, now = Date.now()): Quote { throw new Error(`not implemented ${items}${city}${now}`); }
export function readQuote(code: string, now = Date.now()): Quote { throw new Error(`not implemented ${code}${now}`); }
export function placeOrder(code: string, now = Date.now()): Order { throw new Error(`not implemented ${code}${now}`); }
