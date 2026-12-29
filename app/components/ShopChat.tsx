'use client';

import { useState } from 'react';
import { AiConnect } from '@tensorpass/aiconnect';
import { AiChatPanel, AiConnectProvider } from '@tensorpass/aiconnect-react';
import type { ChatTurn } from '@tensorpass/aiconnect-react';
import { SUGGESTIONS, SYSTEM, TOOL_LABELS } from '../../lib/chat.ts';
import { quoteSchema } from '../../lib/quoteShape.ts';
import { ApprovalQuote } from './ApprovalQuote.tsx';
import { QuoteCard } from './QuoteCard.tsx';

// An order always shows a card, and with a site rule the card offers no "Always approve".
const APPROVAL = { mode: 'ask' as const, rules: [{ tool: 'place_order', effect: 'ask' as const }] };

// A card for each quote of the turn. A refusal is a tool error, not JSON, and gets no card.
function quoteCards(turn: ChatTurn) {
  const cards = turn.tools.flatMap(({ call, result }, index) => {
    if (call.name !== 'quote_order' || !result?.startsWith('{')) return [];
    const quote = quoteSchema.safeParse(JSON.parse(result));
    return quote.success ? [<QuoteCard key={index} quote={quote.data} />] : [];
  });
  return cards.length > 0 ? cards : null;
}

export function ShopChat() {
  // The site key is public. Without one the chat still works with a visitor's own AI.
  const [client] = useState(() => new AiConnect({ siteKey: process.env.NEXT_PUBLIC_TENSORPASS_SITE_KEY || undefined }));
  return (
    <AiConnectProvider client={client} locale="en">
      <AiChatPanel
        mcp="/api/mcp"
        system={SYSTEM}
        title="Shop assistant"
        launcherLabel="Ask about a product or shipping"
        intro="Ask about products, stock or shipping"
        placeholder="Ask a question"
        suggestions={SUGGESTIONS}
        toolLabels={TOOL_LABELS}
        approval={APPROVAL}
        approvalDetails={(call) => (call.name === 'place_order'
          ? <ApprovalQuote code={String(call.arguments.quoteCode ?? '')} />
          : undefined)}
        renderToolResults={quoteCards}
        credit
      />
    </AiConnectProvider>
  );
}
