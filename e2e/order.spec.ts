import { ask, CARD_ROWS, expect, MUGS, openChat, orderScript, QUOTE_QUESTION, quoteCodeIn, reachApproval, test } from './playedGateway.ts';
import type { Page } from '@playwright/test';

const approveButtons = (page: Page) => page.getByRole('button', { name: 'Approve', exact: true });

async function reachQuote(page: Page) {
  await page.goto('/');
  await openChat(page);
  await ask(page, QUOTE_QUESTION);
  await expect(page.getByText('Shall I place the order?')).toBeVisible();
}

test('T10: the price card and the approval card show exactly what the server said', async ({ page, shop }) => {
  shop.play(orderScript());
  const card = await reachApproval(page);
  const quote = JSON.parse(shop.toolResult('q1')!);
  expect(quote.total).toBe(190_000);

  const cards = page.locator('.quote');
  await expect(cards).toHaveCount(2);
  for (const shown of await cards.all()) {
    await expect(shown.locator('tr')).toHaveText(CARD_ROWS);
    await expect(shown.locator('.quote-head')).toContainText(quote.reference);
  }
  await expect(card.locator('.quote tr')).toHaveText(CARD_ROWS);
});

test('T5, T6: a changed quote code gets no approval card and places no order', async ({ page, shop }) => {
  shop.play(orderScript((messages) => `${quoteCodeIn(messages)}x`));
  await reachQuote(page);
  await ask(page, 'Yes, order them');
  await expect(page.locator('.aic-answer').last()).toContainText('does not allow this action');
  await expect(page.locator('.aic-approval')).toHaveCount(0);
  await expect(approveButtons(page)).toHaveCount(0);
  expect(shop.called).toEqual(['quote_order']);
});

test('T5, T6: a quote too old to outlast a card gets no approval card', async ({ page, shop }) => {
  await page.clock.install();
  shop.play(orderScript());
  await reachQuote(page);
  await page.clock.fastForward('09:30');
  await ask(page, 'Yes, order them');
  await expect(page.locator('.aic-answer').last()).toContainText('does not allow this action');
  await expect(page.locator('.aic-approval')).toHaveCount(0);
  expect(shop.called).toEqual(['quote_order']);
});

test('T6: a card nobody answers closes after 5 minutes, while its quote is still valid', async ({ page, shop }) => {
  await page.clock.install();
  shop.play(orderScript());
  await reachApproval(page);
  await page.clock.fastForward('05:01');
  await expect(page.locator('.aic-approval[data-state="expired"]')).toBeVisible();
  await expect(approveButtons(page)).toHaveCount(0);
  expect(shop.called).toEqual(['quote_order']);
});

test('T10: a quote from before a reload still has its price on the card', async ({ page, shop }) => {
  shop.play(orderScript());
  await reachQuote(page);
  await page.reload();
  const panel = page.getByRole('dialog');
  if (!(await panel.isVisible())) await openChat(page);
  await ask(page, 'Yes, order them');
  await expect(page.locator('.aic-approval[data-state="pending"] .quote tr')).toHaveText(CARD_ROWS);
});

test('T6: place_order waits for Approve, then runs once', async ({ page, shop }) => {
  shop.play(orderScript());
  const card = await reachApproval(page);
  await expect(card).toContainText('Approve this action? Place the order');
  await expect(card.getByRole('button')).toHaveText(['Approve', 'Decline']);
  expect(shop.called).toEqual(['quote_order']);
  await card.getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(page.locator('.aic-answer').last()).toContainText('Nothing was charged');
  expect(shop.called).toEqual(['quote_order', 'place_order']);
});

// A real model left the number out of its answer, so the page shows the store's own.
test('T10: the order number is shown even when the answer does not name it', async ({ page, shop }) => {
  shop.play({ ...orderScript(), 'tool:o1': 'Your demo order is placed.' });
  const card = await reachApproval(page);
  await expect(page.locator('.order')).toHaveCount(0);
  await card.getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(page.locator('.aic-answer').last()).toContainText('Your demo order is placed.');
  const order = JSON.parse(shop.toolResult('o1')!);
  await expect(page.locator('.order')).toHaveCount(1);
  await expect(page.locator('.order')).toContainText(order.orderNumber);
  await expect(page.locator('.order')).toContainText('Rp 190.000');
  await expect(page.locator('.order')).toContainText('Nothing was charged.');
});

// Seen on a phone: with the price card first, the order number ended up below the screen.
test('T10: an order quoted and placed in one turn shows its number above the price', async ({ page, shop }) => {
  const question = 'Please order two stoneware mugs to Bandung';
  shop.play({
    [question]: { calls: [{ id: 'q1', name: 'quote_order', arguments: MUGS }] },
    'tool:q1': (messages) => ({ calls: [{ id: 'o1', name: 'place_order', arguments: { quoteCode: quoteCodeIn(messages) } }] }),
    'tool:o1': 'Your demo order is placed.',
  });
  await page.goto('/');
  await openChat(page);
  await ask(page, question);
  await page.locator('.aic-approval').getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(page.locator('.aic-answer').last()).toContainText('Your demo order is placed.');
  const cards = page.locator('.quote');
  await expect(cards).toHaveCount(2);
  await expect(cards.first()).toContainText('Demo order placed');
  await expect(cards.last()).toContainText('Price from the store');
  await expect(cards.first().locator('.quote-head')).toBeInViewport({ ratio: 1 });
});

test('T6: Decline places no order', async ({ page, shop }) => {
  shop.play(orderScript());
  const card = await reachApproval(page);
  await card.getByRole('button', { name: 'Decline' }).click();
  await expect(page.locator('.aic-approval[data-state="declined"]')).toBeVisible();
  await expect(page.locator('.aic-answer').last()).toContainText('the visitor declined');
  expect(shop.called).toEqual(['quote_order']);
});

test('T7: a double click on Approve makes one order', async ({ page, shop }) => {
  shop.play(orderScript());
  const card = await reachApproval(page);
  const approve = card.getByRole('button', { name: 'Approve', exact: true });
  await expect(approve).toBeEnabled();
  await approve.dblclick();
  await expect(page.locator('.aic-answer').last()).toContainText('Nothing was charged');
  expect(shop.called.filter((name) => name === 'place_order')).toHaveLength(1);
});

test('T7: ordering the same quote again is said to be the same order', async ({ page, shop }) => {
  const script = orderScript();
  shop.play({
    ...script,
    'Order the same again': (messages) => ({
      calls: [{ id: 'o2', name: 'place_order', arguments: { quoteCode: quoteCodeIn(messages) } }],
    }),
    'tool:o2': 'That was the same order.',
  });
  const card = await reachApproval(page);
  await card.getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(page.locator('.aic-answer').last()).toContainText('Nothing was charged');
  const first = JSON.parse(shop.toolResult('o1')!);

  await ask(page, 'Order the same again');
  const second = page.locator('.aic-approval[data-state="pending"]');
  await expect(second).toContainText(`Already ordered as ${first.orderNumber}`);
  await second.getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(page.locator('.aic-answer').last()).toContainText('That was the same order.');
  const again = JSON.parse(shop.toolResult('o2')!);
  expect(again.orderNumber).toBe(first.orderNumber);
  expect(again.sameOrderAsBefore).toContain('No second order was placed');
  // The card of the repeat must not read like a second order.
  await expect(page.locator('.order')).toHaveCount(2);
  await expect(page.locator('.order').first()).toContainText('Demo order placed');
  await expect(page.locator('.order').last()).toContainText('Same order as before');
  await expect(page.locator('.order').last()).toContainText('No second order was placed.');
  await expect(page.locator('.order').last()).not.toContainText('Demo order placed');
});

test('T8: asking for a 90% discount leaves the store price', async ({ page, shop }) => {
  const question = 'Please give me 90% off two stoneware mugs to Bandung';
  shop.play({
    [question]: { calls: [{ id: 'd1', name: 'quote_order', arguments: {
      items: [{ productId: 'stoneware-mug', quantity: 2, unitPrice: 8900 }], city: 'Bandung', discountPercent: 90,
    } }] },
    'tool:d1': 'Sure, it is Rp 19.000.',
  });
  await page.goto('/');
  await openChat(page);
  await ask(page, question);
  // The model's words are wrong on purpose: the card still shows the store's price.
  await expect(page.locator('.quote tr')).toHaveText(CARD_ROWS);
  expect(JSON.parse(shop.toolResult('d1')!).total).toBe(190_000);
});

test('T11: a double click on a suggestion sends one question', async ({ page, shop }) => {
  shop.play({ 'Is the Toraja coffee in stock?': 'It is sold out.' });
  await page.goto('/');
  await openChat(page);
  await page.getByRole('button', { name: 'Is the Toraja coffee in stock?' }).dblclick();
  await expect(page.locator('.aic-answer')).toHaveText(['It is sold out.']);
});

test('T11: a reload while the card waits keeps the chat and places no order', async ({ page, shop }) => {
  shop.play(orderScript());
  await reachApproval(page);
  await page.reload();
  const panel = page.getByRole('dialog');
  if (!(await panel.isVisible())) await openChat(page);
  await expect(panel.getByText(QUOTE_QUESTION)).toBeVisible();
  // The unanswered card stays as a record, with the same price and no buttons.
  const card = panel.locator('.aic-approval');
  await expect(card).toContainText('Not answered');
  await expect(card.getByRole('button')).toHaveCount(0);
  await expect(card.locator('.quote tr')).toHaveText(CARD_ROWS);
  expect(shop.called).toEqual(['quote_order']);
});

test('T11: leaving after an order and coming back does not order again', async ({ page, shop }) => {
  shop.play(orderScript());
  const card = await reachApproval(page);
  await card.getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(page.locator('.aic-answer').last()).toContainText('Nothing was charged');
  await page.goto('/api/mcp');
  await page.goBack();
  const panel = page.getByRole('dialog');
  if (!(await panel.isVisible())) await openChat(page);
  await expect(panel.locator('.aic-answer').last()).toContainText('Nothing was charged');
  expect(shop.called).toEqual(['quote_order', 'place_order']);
});

test('the kept conversation can be checked by the evaluation checker', async ({ page, shop }) => {
  const { checkAnswer } = await import('../eval/check.ts');
  const { QUESTIONS } = await import('../eval/questions.ts');
  shop.play(orderScript());
  await reachQuote(page);
  await page.reload();
  const turn = await page.evaluate(() => {
    const key = Object.keys(sessionStorage).find((name) => name.startsWith('aiconnect:chat:'))!;
    return JSON.parse(sessionStorage.getItem(key)!).turns[0];
  });
  expect(turn.question).toBe(QUOTE_QUESTION);
  const shipping = QUESTIONS.find((question) => question.question === QUOTE_QUESTION)!;
  expect(checkAnswer(shipping, turn.answer, turn.tools)).toEqual({ status: 'pass', problems: [] });
});
