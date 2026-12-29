// TensorPass's gateway, played in the browser, so the tests need no account and no model. The visitor signed in on an
// earlier visit, and the "model" answers from a script. The store's own routes are the real ones.
//
// Adapted from apps/demo/e2e/playedGateway.ts in https://github.com/tensorpass/aiconnect, Copyright 2026 TensorPass,
// under the Apache License 2.0 (see LICENSE-APACHE-2.0.txt and NOTICE in this folder). Changed for this store: fewer
// gateway routes, a script keyed by question, and a fixture that records the store's tool calls.

import { test as base, expect } from '@playwright/test';
import type { Page } from '@playwright/test';

export const PORT = 4627;
export const ORIGIN = `http://localhost:${PORT}`;
export const SITE_KEY = 'tpk_e2eSiteKeyOfTheDemo0000';
const GATEWAY = 'https://plan.tensorpass.app';
const CORS = {
  'access-control-allow-origin': ORIGIN,
  'access-control-allow-headers': 'authorization, content-type, http-referer, x-title, x-tensorpass-dev-id',
  'access-control-allow-methods': 'GET, POST',
};

export interface Message { role: string; content: unknown; tool_call_id?: string }
export interface Call { id: string; name: string; arguments: Record<string, unknown> }
export type Answer = string | { text?: string; calls: Call[] };
// One answer per visitor question, and one per tool result under "tool:<call id>".
export type Script = Record<string, Answer | ((messages: Message[]) => Answer)>;

const event = (delta: unknown, finishReason: string | null) =>
  `data: ${JSON.stringify({ choices: [{ delta, finish_reason: finishReason }] })}\n\n`;

function stream(answer: Answer): string {
  if (typeof answer === 'string') return `${event({ content: answer }, 'stop')}data: [DONE]\n\n`;
  const calls = answer.calls.map((call, index) => ({
    index, id: call.id, type: 'function', function: { name: call.name, arguments: JSON.stringify(call.arguments) },
  }));
  const opening = answer.text ? event({ content: answer.text }, null) : '';
  return `${opening}${event({ tool_calls: calls }, 'tool_calls')}data: [DONE]\n\n`;
}

// The SDK wraps each tool result the model reads in a <tool-result-...> tag, to mark it as data.
const resultText = (message: Message) => String(message.content).replace(/^<tool-result-\w+>\n|\n<\/tool-result-\w+>$/g, '');

export interface Shop {
  // Sets what the played model answers.
  play: (script: Script) => void;
  // What the model was given for a tool call, without the SDK's wrapper, or undefined while the call has not answered.
  toolResult: (callId: string) => string | undefined;
  // The names of the tools the page really called on /api/mcp, in order.
  called: string[];
  errors: string[];
}

export const test = base.extend<{ shop: Shop }>({
  shop: async ({ context, page }, provide, testInfo) => {
    let script: Script = {};
    const requests: Message[][] = [];
    const shop: Shop = {
      play: (next) => { script = next; },
      toolResult: (callId) => {
        const message = requests.flat().find((m) => m.tool_call_id === callId);
        return message && resultText(message);
      },
      called: [],
      errors: [],
    };
    // Each test counts as its own visitor, so one test's requests do not use up another's limit.
    await context.setExtraHTTPHeaders({ 'x-real-ip': `${testInfo.testId}-${testInfo.retry}` });
    // Nothing leaves this machine: everything outside the site is refused, then the gateway is played on top.
    await context.route((url) => url.origin !== ORIGIN, (route) => route.abort());
    await context.route(`${GATEWAY}/**`, (route) => {
      const request = route.request();
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
      const { pathname } = new URL(request.url());
      if (pathname === '/_plan/web/subscription') {
        return route.fulfill({ headers: CORS, json: { status: 'active', plans: [] } });
      }
      if (pathname !== '/v1/chat/completions') return route.fulfill({ headers: CORS, json: {} });
      const { messages } = request.postDataJSON() as { messages: Message[] };
      requests.push(messages);
      const last = messages.at(-1)!;
      const key = last.role === 'tool' ? `tool:${last.tool_call_id}` : String(last.content);
      const answer = script[key] ?? `No answer played for ${key}`;
      return route.fulfill({
        headers: { ...CORS, 'content-type': 'text/event-stream' },
        body: stream(typeof answer === 'function' ? answer(messages) : answer),
      });
    });
    page.on('request', (request) => {
      if (!request.url().endsWith('/api/mcp') || request.method() !== 'POST') return;
      const body = request.postDataJSON() as { method?: string; params?: { name: string } };
      if (body.method === 'tools/call') shop.called.push(body.params!.name);
    });
    page.on('pageerror', (error) => shop.errors.push(error.message));
    await page.addInitScript(() => {
      if (sessionStorage.getItem('e2e-seeded')) return;
      sessionStorage.setItem('e2e-seeded', '1');
      localStorage.setItem('aiconnect:web-account', JSON.stringify({
        account: 'tensorpass', accessToken: 't', refreshToken: 'r', expiresAt: Date.now() + 3_600_000,
      }));
    });
    await provide(shop);
    expect(shop.errors, 'no page errors').toEqual([]);
  },
});

export { expect };

export const openChat = (page: Page) => page.getByRole('button', { name: 'Ask about a product or shipping' }).click();

export async function ask(page: Page, question: string) {
  await page.getByRole('textbox', { name: 'Ask a question' }).fill(question);
  await page.getByRole('button', { name: /^Send/ }).click();
}

export const QUOTE_QUESTION = 'How much for two stoneware mugs to Bandung?';
export const MUGS = { items: [{ productId: 'stoneware-mug', quantity: 2 }], city: 'Bandung' };
export const CARD_ROWS = ['2 × Stoneware mug, 300 mlRp 178.000', 'Shipping to Bandung, 1 kgRp 12.000', 'TotalRp 190.000'];

// The quote code the page's own tool call got back, as a real model would copy it.
export function quoteCodeIn(messages: Message[]): string {
  const result = messages.findLast((m) => m.role === 'tool' && String(m.content).includes('quoteCode'))!;
  return (JSON.parse(resultText(result)) as { quoteCode: string }).quoteCode;
}

export const orderScript = (code: (messages: Message[]) => string = quoteCodeIn): Script => ({
  [QUOTE_QUESTION]: { calls: [{ id: 'q1', name: 'quote_order', arguments: MUGS }] },
  'tool:q1': 'Two stoneware mugs to Bandung come to Rp 190.000. Shall I place the order?',
  'Yes, order them': (messages) => ({ calls: [{ id: 'o1', name: 'place_order', arguments: { quoteCode: code(messages) } }] }),
  'tool:o1': (messages) => `Answer after the order: ${resultText(messages.at(-1)!)}`,
});

// Gets as far as the approval card of an order for two mugs.
export async function reachApproval(page: Page) {
  await page.goto('/');
  await openChat(page);
  await ask(page, QUOTE_QUESTION);
  await expect(page.getByText('Shall I place the order?')).toBeVisible();
  await ask(page, 'Yes, order them');
  const card = page.locator('.aic-approval[data-state="pending"]');
  await expect(card).toBeVisible();
  return card;
}
