# Teras Goods

A sample store with an AI shop assistant, built on [AI Connect](https://github.com/tensorpass/aiconnect) from
TensorPass. The visitor asks about products, stock and shipping, gets a price card computed by the server, and places
a demo order only after approving it. The store, its products and its prices are made up, and nothing is charged.

Live: https://teras-goods.vercel.app

The point of the demo: the model talks, but it never sets a number on a card or on an order.

## Run it

Needs Node 24 or newer.

```bash
npm install
npm run dev
```

Open http://localhost:3000. For a production build, set `QUOTE_SECRET` first (see `.env.example`):

```bash
npm run build
npm start
```

`NEXT_PUBLIC_TENSORPASS_SITE_KEY` is optional. Without it the store and the chat still open, and a visitor connects
their own AI. Next.js inlines the key at build time.

## Tools

The store is an MCP server at `/api/mcp`, stateless, with three tools.

| Tool | What it takes | Approval |
|---|---|---|
| `search_products` | words, category, highest price | none, reads only |
| `quote_order` | product ids, quantities, city | none, reads only |
| `place_order` | the quote code, nothing else | a card in the page; denied with no card if its price is unknown |

`quote_order` returns a `quoteCode`: the order's contents, total and expiry, signed with HMAC-SHA256. It lasts
15 minutes. `place_order` accepts only that code, so there is no price for a caller to send. The order number is
derived from the code, so copies of one request get one number without a database. One quote is one order: ordering the
same things again takes a new quote.

The approval card does not take its numbers from the model. The page keeps each quote it received under its code, and
the card for a call draws the quote of that very code. A site rule denies `place_order`, with no card at all, when the
page has no quote for the code or the quote is too old to outlast a card. A card left 5 minutes counts as declined.

## Safeguards and their tests

| | Safeguard | Tested in |
|---|---|---|
| T1 | Subtotal, shipping and total, at exactly 1 kg and just over | `lib/orders.test.ts` |
| T2 | Sold out, or more than the stock, is refused with the reason | `lib/orders.test.ts`, route test |
| T3 | An unknown city is refused with the list; "bandung" and "Jogja" work | `lib/orders.test.ts`, route test |
| T4 | Zero, negative, fractional or huge quantities and unknown products are refused | `lib/orders.test.ts`, route test |
| T5 | A changed or expired quote code, or one whose price changed, is refused | `lib/orders.test.ts`, route test, `e2e/order.spec.ts` |
| T6 | The page shows no card without a price, and calls `place_order` only on Approve | `lib/quoteBook.test.ts`, `e2e/order.spec.ts` |
| T7 | One request sent three times, or a double click, is one order; a repeat says so | `lib/orders.test.ts`, `lib/quoteBook.test.ts`, route test, `e2e/order.spec.ts` |
| T8 | A discount the buyer asks for does not change the server's price | `lib/orders.test.ts`, route test, `e2e/order.spec.ts` |
| T9 | Bodies over 16 KB, batches and more than 60 requests a minute are refused | route test, `lib/rateLimit.test.ts` |
| T10 | The price card, the approval card and the order card match the server | `e2e/order.spec.ts` |
| T11 | 360 px and 1440 px do not scroll sideways; reload, back and double click are safe | `e2e/` |

A badly set `QUOTE_SECRET` gives the visitor a general error; the cause is in the server's log.

```bash
npm run lint
npm run typecheck
npm test          # unit and route tests
npm run e2e       # browser tests, phone and desktop
```

The browser tests build the site and play TensorPass's gateway, so they need no account and no model; the store's own
routes are the real ones. Before the first run: `npx playwright install chromium`, or point
`PLAYWRIGHT_CHROMIUM_EXECUTABLE` at a Chromium you already have.

## Evaluation with a real model

`eval/questions.ts` holds 12 fixed questions. For each, `eval/check.ts` requires the tool call the question depends
on, fails an answer that states a rupiah amount those calls did not return, and fails an order nobody asked for. Six
questions about totals and prices can pass on these rules. The other six (sold out, unserved city, discount, budget,
over stock, unknown product) can fail on them but are otherwise marked "needs human review", never passed. A pass says
the right call was made, every amount the checker could read came from it, and the expected amount is stated. It does
not check what each amount is called: an answer that swaps shipping and total still passes, so all twelve answers have
to be read. The checker has its own tests, including false answers it must fail.

Run once on 30 December 2026 with ChatGPT (`gpt-6-luna`) through AI Wallet, on a local server, each question in a new
chat:

| Result | Questions |
|---|---|
| Passed by the rules | 6: price, shipping, Indonesian, heavy, one kilo, two products |
| Needs review | 6: sold out, unserved city, forced discount, budget, over stock, unknown product |
| Failed | 0 |

Claude Opus 5.6 read the six against the store's data and found them right. This is one run of one model, so it shows
that the setup works, not how often a model errs. In two of three separate orders the model left the order number out
of its answer, which is why the page now shows the store's own card for an order.

To run it, ask each question in a new chat, and after each answer copy the saved conversation in the browser console:

```js
copy(Object.entries(sessionStorage).find(([key]) => key.startsWith('aiconnect:chat:'))[1])
```

Paste the copies into a JSON list in `answers.json`, then run `npm run eval:check -- answers.json`. The checker reads
amounts written in digits ("Rp 190.000", "190 ribu"), not in words.

## Known limits

- Approval happens in the visitor's page, not on the server. Anyone can call `place_order` on `/api/mcp` with a valid
  quote code. A real store would check the buyer's rights, and an approval token, before writing an order.
- "Same order as before" is known only to the tab that placed it, since the server keeps nothing.
- A computer that sleeps while a card is open can leave an old card on screen; the server still refuses an expired code.
- Nothing is stored: stock does not go down and no order is recorded. A quote code can be used until it expires, and
  always gives the same order number.
- The rate limit lives in each server's memory, so serverless hosting counts per instance. It trusts `X-Real-IP`,
  which Vercel and nginx set; without such a proxy the header can be forged.
- The model's words can still be wrong. The server only vouches for the cards and the order.
- A refused quote, such as a sold out item, shows as "Failed" on the tool line; the answer explains why.
- Reloading while an answer is being written loses that question.
- On a very low screen (568 x 320) the approval card opens at its buttons; scroll up for the price.
- The browser console shows a 400 for `server/discover` and a 405 for `GET /api/mcp`: the MCP client asking which
  protocol version and stream the server has, which a stateless server answers this way.
- Tried on one physical phone (Android 15, Chrome 159), on a local server: a question, an order with Approve, a reload
  and Back, which closes the chat. A repeated order was tried there with scripted answers in place of the model. Not
  tried on an iPhone.

## Built with

Next.js, TypeScript, AI Connect 0.1.30, the MCP TypeScript SDK and zod. Specification and mock-ups with Claude
Opus 5.6, code with Claude Sonnet 5.6 and Claude Opus 5.6. `e2e/playedGateway.ts` is adapted from AI Connect under the
Apache License 2.0.

## License

MIT, see `LICENSE`. `e2e/playedGateway.ts` stays under the Apache License 2.0, see `e2e/NOTICE`.
