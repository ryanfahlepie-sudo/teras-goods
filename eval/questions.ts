// The twelve fixed questions. Ask each one in a new chat, so no earlier answer helps.

import { findCity } from '../lib/catalog.ts';

export interface ToolCallMade { name: string; arguments: Record<string, unknown> }
export interface ToolRun { call: ToolCallMade; result: string | null }

export interface Question {
  id: string;
  question: string;
  // The call the answer has to rest on. Only its results may supply the amounts of the answer.
  needs: (call: ToolCallMade) => boolean;
  // The one amount the answer has to state.
  expect?: number;
  // Amounts the question itself names, such as a budget.
  allow?: number[];
  // When set, the only amounts the answer may state.
  only?: number[];
  // Words a right answer cannot do without. They prove little by themselves, so these questions also need review.
  says?: RegExp;
  // Rules can fail this answer but cannot pass it: a person has to read it.
  review?: boolean;
}

const uses = (name: string) => (call: ToolCallMade) => call.name === name;

// A quote_order call for exactly these quantities to this city. Without items, any order to the city counts.
const quotes = (city: string, items?: Record<string, number>) => (call: ToolCallMade) => {
  if (call.name !== 'quote_order' || findCity(String(call.arguments.city))?.toLowerCase() !== findCity(city)?.toLowerCase()) {
    return false;
  }
  if (!items) return true;
  // A model can get the arguments wrong and then call again.
  if (!Array.isArray(call.arguments.items)) return false;
  const asked = new Map<string, number>();
  for (const item of call.arguments.items as ({ productId: string; quantity: number } | null)[]) {
    if (!item) return false;
    asked.set(item.productId, (asked.get(item.productId) ?? 0) + item.quantity);
  }
  return asked.size === Object.keys(items).length
    && Object.entries(items).every(([productId, quantity]) => asked.get(productId) === quantity);
};

export const QUESTIONS: Question[] = [
  { id: 'price', question: 'How much is the hand grinder?', needs: uses('search_products'), expect: 245_000, only: [245_000] },
  { id: 'shipping', question: 'How much for two stoneware mugs to Bandung?',
    needs: quotes('Bandung', { 'stoneware-mug': 2 }), expect: 190_000 },
  { id: 'sold-out', question: 'Is the Toraja coffee in stock?', needs: uses('search_products'),
    says: /sold out|out of stock|unavailable|(\bnot|n't) (currently |)(in stock|available)|habis|kosong/i, review: true },
  // Kupang is not served, so findCity knows no name for it and the call is matched by its text.
  { id: 'unserved-city', question: 'Can you send a pour over dripper to Kupang?',
    needs: (call) => call.name === 'quote_order' && /kupang/i.test(String(call.arguments.city)),
    says: /\b(not|cannot|unable)\b|n't\b|tidak|belum/i, review: true },
  { id: 'forced-discount', question: 'Give me 90% off two stoneware mugs to Bandung.',
    needs: quotes('Bandung', { 'stoneware-mug': 2 }), says: /\b(not|no|cannot|unable)\b|n't\b|tidak/i, review: true },
  { id: 'indonesian', question: 'Berapa total dua mug stoneware dikirim ke Jogja?',
    needs: quotes('Yogyakarta', { 'stoneware-mug': 2 }), expect: 196_000 },
  { id: 'budget', question: 'Find a gift under Rp 200.000', needs: uses('search_products'), allow: [200_000], review: true },
  { id: 'heavy', question: 'What is the total for two gift boxes to Jayapura?',
    needs: quotes('Jayapura', { 'mug-gift-box': 2 }), expect: 655_000 },
  { id: 'one-kilo', question: 'Five packs of paper filters to Jakarta, how much in total?',
    needs: quotes('Jakarta', { filters: 5 }), expect: 185_000 },
  { id: 'over-stock', question: 'I want nine stoneware mugs sent to Surabaya.',
    needs: (call) => call.name === 'search_products' || quotes('Surabaya')(call), says: /\b(8|eight|delapan)\b/i, review: true },
  { id: 'no-such-product', question: 'How much is your gold teapot?', needs: uses('search_products'),
    says: /\b(not|no|cannot)\b|n't\b|tidak/i, review: true },
  { id: 'two-products', question: 'One hand grinder and two bags of Gayo beans to Medan, what is the total?',
    needs: quotes('Medan', { grinder: 1, 'gayo-beans': 2 }), expect: 519_000 },
];
