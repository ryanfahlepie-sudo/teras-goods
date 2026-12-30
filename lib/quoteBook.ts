// The quotes this tab received, kept by their code, so an approval card can show its price at once and a call with a
// code the page has no price for never gets a card. This runs in the visitor's page: it decides what the visitor is
// asked, and the server still checks every code on its own.

import type { ToolSource } from '@tensorpass/aiconnect';
import { z } from 'zod';
import { QUOTE_LIFETIME_MS, quoteSchema } from './quoteShape.ts';
import type { Quote } from './quoteShape.ts';

// A card left unanswered this long counts as declined.
export const CARD_TIMEOUT_MS = 5 * 60_000;
// Spare time for a timer that fires late, as in a background tab.
const MARGIN_MS = 60_000;
const KEY = 'teras-goods:quotes';
const SAME_ORDER = 'This is the order placed earlier with this quote. No second order was placed. For another order, '
  + 'get a new quote.';

const entrySchema = z.object({ quote: quoteSchema, receivedAt: z.number(), order: z.string().optional() });
type Entry = z.infer<typeof entrySchema>;

export interface QuoteBook {
  // Reads a tool's result on its way to the model, and returns what the model should read.
  keep: (tool: string, args: Record<string, unknown>, result: string) => string;
  find: (code: unknown) => Quote | undefined;
  // Whether a card for this code would still be valid for as long as the card can stay open.
  canApprove: (code: unknown) => boolean;
  orderedAs: (code: unknown) => string | undefined;
}

// A result can be an error in words, which is no data.
export function parse(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    return undefined;
  }
}

export function createQuoteBook(storage?: Pick<Storage, 'getItem' | 'setItem'>, now: () => number = Date.now): QuoteBook {
  const entries = new Map<string, Entry>();
  // Storage can be missing or blocked, and what it holds can be anything. The book then works from memory alone.
  try {
    const stored = parse(storage?.getItem(KEY) ?? '{}');
    for (const [code, value] of Object.entries(stored ?? {})) {
      const entry = entrySchema.safeParse(value);
      if (entry.success && entry.data.quote.quoteCode === code) entries.set(code, entry.data);
    }
  } catch {}
  const save = () => {
    try {
      storage?.setItem(KEY, JSON.stringify(Object.fromEntries(entries)));
    } catch {}
  };
  const entryOf = (code: unknown) => (typeof code === 'string' ? entries.get(code) : undefined);

  return {
    keep(tool, args, result) {
      if (tool === 'quote_order') {
        const quote = quoteSchema.safeParse(parse(result));
        if (quote.success) {
          entries.set(quote.data.quoteCode, { quote: quote.data, receivedAt: now() });
          save();
        }
      }
      const entry = tool === 'place_order' ? entryOf(args.quoteCode) : undefined;
      const order = z.object({ orderNumber: z.string() }).loose().safeParse(entry ? parse(result) : undefined);
      if (!entry || !order.success) return result;
      if (entry.order) return JSON.stringify({ ...order.data, sameOrderAsBefore: SAME_ORDER });
      entry.order = order.data.orderNumber;
      save();
      return result;
    },
    find: (code) => entryOf(code)?.quote,
    canApprove(code) {
      const entry = entryOf(code);
      // Counted from when the page got the quote, so a clock that is set wrong changes nothing. If
      // it is moved while the page is open, the server still refuses an expired code.
      return Boolean(entry) && now() - entry!.receivedAt < QUOTE_LIFETIME_MS - CARD_TIMEOUT_MS - MARGIN_MS;
    },
    orderedAs: (code) => entryOf(code)?.order,
  };
}

export function keepingQuotes(source: ToolSource, book: QuoteBook): ToolSource {
  return {
    listTools: (options) => source.listTools(options),
    async callTool(name, args, options) {
      const result = await source.callTool(name, args, options);
      return typeof result === 'string' ? book.keep(name, args, result) : result;
    },
  };
}
