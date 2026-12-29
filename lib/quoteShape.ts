import { z } from 'zod';

export const QUOTE_LIFETIME_MS = 15 * 60_000;

const line = z.object({
  productId: z.string(), name: z.string(), quantity: z.number(), unitPrice: z.number(), lineTotal: z.number(),
});

export const quoteSchema = z.object({
  quoteCode: z.string(), reference: z.string(), expiresAt: z.string(), city: z.string(), lines: z.array(line),
  subtotal: z.number(), billedKg: z.number(), ratePerKg: z.number(), shipping: z.number(), total: z.number(),
});

export type Quote = z.infer<typeof quoteSchema>;

export interface Order {
  orderNumber: string;
  status: 'demo order placed';
  note: string;
  city: string;
  lines: Quote['lines'];
  total: number;
}
