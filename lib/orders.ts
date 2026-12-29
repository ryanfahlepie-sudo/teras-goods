// Every price, weight and limit is decided here, on the server. Callers send product ids, quantities and a city,
// or a quote code; they never send a price.

import { createHash } from 'node:crypto';
import { findCity, PRODUCTS, SHIPPING_PER_KG } from './catalog.ts';
import { hmac, openQuote, signQuote } from './quoteCode.ts';
import { QUOTE_LIFETIME_MS } from './quoteShape.ts';
import type { Order, Quote } from './quoteShape.ts';

export const MAX_ITEMS = 8;
export const MAX_QUANTITY = 99;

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

function priceLines(items: Item[]) {
  if (items.length === 0 || items.length > MAX_ITEMS) {
    throw new OrderError('empty_order', `An order holds 1 to ${MAX_ITEMS} items.`);
  }
  // A product written twice is added up first, so two lines cannot take more than the stock together.
  const wanted = new Map<string, number>();
  for (const { productId, quantity } of items) {
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) {
      throw new OrderError('invalid_quantity', `A quantity is a whole number from 1 to ${MAX_QUANTITY}.`, { productId });
    }
    wanted.set(productId, (wanted.get(productId) ?? 0) + quantity);
  }
  return [...wanted].map(([productId, quantity]) => {
    const product = PRODUCTS.find((candidate) => candidate.id === productId);
    if (!product) {
      throw new OrderError('unknown_product', 'The store has no such product. Search the store for its id.', { productId });
    }
    if (quantity > product.stock) {
      const why = product.stock === 0 ? 'is sold out' : `has only ${product.stock} in stock`;
      throw new OrderError('insufficient_stock', `${product.name} ${why}.`, { productId, stock: product.stock });
    }
    return {
      productId, name: product.name, quantity, unitPrice: product.price, lineTotal: product.price * quantity,
      weightG: product.weightG * quantity,
    };
  });
}

function price(items: Item[], cityName: string) {
  const priced = priceLines(items);
  const city = findCity(cityName);
  if (!city) {
    throw new OrderError('unknown_city', 'The store does not ship to that city.', { served: [...SHIPPING_PER_KG.keys()] });
  }
  const ratePerKg = SHIPPING_PER_KG.get(city)!;
  const billedKg = Math.ceil(priced.reduce((sum, line) => sum + line.weightG, 0) / 1000);
  const subtotal = priced.reduce((sum, line) => sum + line.lineTotal, 0);
  const shipping = billedKg * ratePerKg;
  const lines = priced.map((line) => ({
    productId: line.productId, name: line.name, quantity: line.quantity, unitPrice: line.unitPrice,
    lineTotal: line.lineTotal,
  }));
  return { city, lines, subtotal, billedKg, ratePerKg, shipping, total: subtotal + shipping };
}

// A short name for a quote, for people to compare cards by. It carries no authority.
const reference = (code: string) => `Q-${createHash('sha256').update(code).digest('hex').slice(0, 4).toUpperCase()}`;

const asQuote = (quoteCode: string, expiresAt: number, priced: ReturnType<typeof price>): Quote => ({
  quoteCode, reference: reference(quoteCode), expiresAt: new Date(expiresAt).toISOString(), ...priced,
});

export function createQuote(items: Item[], city: string, now = Date.now()): Quote {
  const priced = price(items, city);
  const expiresAt = now + QUOTE_LIFETIME_MS;
  const code = signQuote({
    i: priced.lines.map((line) => [line.productId, line.quantity]), c: priced.city, t: priced.total, e: expiresAt,
  });
  return asQuote(code, expiresAt, priced);
}

export function readQuote(code: string, now = Date.now()): Quote {
  const payload = openQuote(code);
  if (!payload) {
    throw new OrderError('invalid_quote', 'This quote code was not issued by the store. Ask for a new quote.');
  }
  if (now >= payload.e) {
    throw new OrderError('expired_quote', 'This quote has expired. Ask for a new quote.');
  }
  const priced = price(payload.i.map(([productId, quantity]) => ({ productId, quantity })), payload.c);
  // The store's prices can change between a quote and its order, for example across a deploy.
  if (priced.total !== payload.t) {
    throw new OrderError('expired_quote', 'The price has changed. Ask for a new quote.');
  }
  return asQuote(code, payload.e, priced);
}

// Nothing is stored. The order number comes from the quote code, so copies of one order get one number.
export function placeOrder(code: string, now = Date.now()): Order {
  const quote = readQuote(code, now);
  return {
    orderNumber: `TG-${hmac(`order:${code}`).toString('hex').slice(0, 6).toUpperCase()}`,
    status: 'demo order placed',
    note: 'This is a demo order. Nothing was charged.',
    city: quote.city,
    lines: quote.lines,
    total: quote.total,
  };
}
