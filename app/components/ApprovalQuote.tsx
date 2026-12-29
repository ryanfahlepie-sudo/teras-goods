'use client';

// What an order waiting for approval will cost, asked from the server by the quote code of that very call.

import { useEffect, useRef, useState } from 'react';
import { quoteSchema } from '../../lib/quoteShape.ts';
import type { Quote } from '../../lib/quoteShape.ts';
import { QuoteCard } from './QuoteCard.tsx';

type State = { quote: Quote } | { problem: string } | null;

const UNCHECKED = 'The price could not be checked. Decline, then try again.';

export function ApprovalQuote({ code }: { code: string }) {
  const [state, setState] = useState<State>(null);
  const box = useRef<HTMLDivElement>(null);
  // The price arrives after the card was drawn and makes it taller. The chat does not follow that growth, so a
  // waiting card is brought back into view, or its buttons would sit below the screen of a phone.
  useEffect(() => {
    const card = box.current?.closest('.aic-approval');
    if (state && card?.querySelector('button')) card.scrollIntoView({ block: 'nearest' });
  }, [state]);
  useEffect(() => {
    const request = new AbortController();
    fetch(`/api/quote?code=${encodeURIComponent(code)}`, { signal: request.signal })
      .then(async (response) => {
        const body = await response.json();
        const quote = quoteSchema.safeParse(body);
        if (response.ok && quote.success) setState({ quote: quote.data });
        // 400 is the store refusing the code, and place_order refuses the same code.
        else setState({ problem: response.status === 400
          ? `No valid price for this order, so it cannot be placed. ${body.message}` : UNCHECKED });
      })
      .catch(() => {
        if (!request.signal.aborted) setState({ problem: UNCHECKED });
      });
    return () => request.abort();
  }, [code]);

  return (
    <div ref={box}>
      {!state && <p className="quote-status">Checking the price with the store…</p>}
      {state && 'quote' in state && <QuoteCard quote={state.quote} />}
      {state && 'problem' in state && <p className="quote-status" role="alert">{state.problem}</p>}
    </div>
  );
}
