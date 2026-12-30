'use client';

import { useState } from 'react';
import { AiConnect, McpToolSource } from '@tensorpass/aiconnect';
import { AiChatPanel, AiConnectProvider } from '@tensorpass/aiconnect-react';
import type { ChatTurn } from '@tensorpass/aiconnect-react';
import { SUGGESTIONS, SYSTEM, TOOL_LABELS } from '../../lib/chat.ts';
import { CARD_TIMEOUT_MS, createQuoteBook, keepingQuotes } from '../../lib/quoteBook.ts';
import type { QuoteBook } from '../../lib/quoteBook.ts';
import { orderSchema, quoteSchema } from '../../lib/quoteShape.ts';
import { OrderCard } from './OrderCard.tsx';
import { QuoteCard } from './QuoteCard.tsx';

// A card for each quote and each order of the turn, so neither a price nor an order number hangs on the model's words.
// A refusal is a tool error, not JSON, and gets no card.
function storeCards(turn: ChatTurn) {
  const cards = turn.tools.flatMap(({ call, result }, index) => {
    if (!result?.startsWith('{')) return [];
    if (call.name === 'place_order') {
      const order = orderSchema.safeParse(JSON.parse(result));
      return order.success ? [<OrderCard key={index} order={order.data} />] : [];
    }
    if (call.name !== 'quote_order') return [];
    const quote = quoteSchema.safeParse(JSON.parse(result));
    return quote.success ? [<QuoteCard key={index} quote={quote.data} />] : [];
  });
  return cards.length > 0 ? cards : null;
}

// What the order of a card costs, from the quote the page got for that very code.
function orderDetails(book: QuoteBook, code: unknown) {
  const quote = book.find(code);
  if (!quote) return <p className="quote-status">The price of this order is no longer available.</p>;
  const ordered = book.orderedAs(code);
  return (
    <>
      <QuoteCard quote={quote} />
      {ordered && <p className="quote-status">Already ordered as {ordered}. Approving places no second order.</p>}
    </>
  );
}

function setUp() {
  // The tab's storage, read through functions because there is no window while the server renders.
  const book = createQuoteBook({
    getItem: (key) => window.sessionStorage.getItem(key),
    setItem: (key, value) => window.sessionStorage.setItem(key, value),
  });
  return {
    book,
    // The site key is public. Without one the chat still works with a visitor's own AI.
    client: new AiConnect({ siteKey: process.env.NEXT_PUBLIC_TENSORPASS_SITE_KEY || undefined }),
    tools: keepingQuotes(new McpToolSource('/api/mcp'), book),
    // The first matching rule settles a call: no card without a price, and otherwise always a card. With a site rule
    // the card offers no "Always approve".
    approval: {
      mode: 'ask' as const,
      timeoutMs: CARD_TIMEOUT_MS,
      rules: [
        { tool: 'place_order', when: (args: Record<string, unknown>) => !book.canApprove(args.quoteCode), effect: 'deny' as const },
        { tool: 'place_order', effect: 'ask' as const },
      ],
    },
  };
}

export function ShopChat() {
  const [{ book, client, tools, approval }] = useState(setUp);
  return (
    <AiConnectProvider client={client} locale="en">
      <AiChatPanel
        tools={tools}
        system={SYSTEM}
        title="Shop assistant"
        launcherLabel="Ask about a product or shipping"
        intro="Ask about products, stock or shipping"
        placeholder="Ask a question"
        suggestions={SUGGESTIONS}
        toolLabels={TOOL_LABELS}
        approval={approval}
        approvalDetails={(call) => (call.name === 'place_order'
          ? orderDetails(book, call.arguments.quoteCode)
          : undefined)}
        renderToolResults={storeCards}
        credit
      />
    </AiConnectProvider>
  );
}
