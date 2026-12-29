import { ask, CARD_ROWS, expect, openChat, orderScript, QUOTE_QUESTION, quoteCodeIn, reachApproval, test } from './playedGateway.ts';

test('T10: the price card and the approval card show exactly what the server says', async ({ page, shop, request }) => {
  shop.play(orderScript());
  const card = await reachApproval(page);
  const quote = JSON.parse(shop.toolResult('q1')!);
  const server = await (await request.get(`/api/quote?code=${encodeURIComponent(quote.quoteCode)}`)).json();
  expect(server).toEqual(quote);
  expect(server.total).toBe(190_000);

  const cards = page.locator('.quote');
  await expect(cards).toHaveCount(2);
  for (const shown of await cards.all()) {
    await expect(shown.locator('tr')).toHaveText(CARD_ROWS);
    await expect(shown.locator('.quote-head')).toContainText(server.reference);
  }
  await expect(card.locator('.quote tr')).toHaveText(CARD_ROWS);
});

test('T10: a changed quote code shows no price and places no order', async ({ page, shop }) => {
  shop.play(orderScript((messages) => `${quoteCodeIn(messages)}x`));
  const card = await reachApproval(page);
  await expect(card.getByRole('alert')).toContainText('No valid price for this order');
  await expect(card.locator('.quote')).toHaveCount(0);
  await expect(card).not.toContainText('Rp ');
  await card.getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(page.locator('.aic-answer').last()).toContainText('invalid_quote');
  expect(shop.toolResult('o1')).not.toContain('orderNumber');
});

test('T10: a price that cannot be read shows no numbers', async ({ page, shop }) => {
  shop.play(orderScript());
  await page.route('**/api/quote?*', (route) => route.abort());
  const card = await reachApproval(page);
  await expect(card.getByRole('alert')).toHaveText('The price could not be checked. Decline, then try again.');
  await expect(card).not.toContainText('Rp ');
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
  await page.goto('/api/quote');
  await page.goBack();
  const panel = page.getByRole('dialog');
  if (!(await panel.isVisible())) await openChat(page);
  await expect(panel.locator('.aic-answer').last()).toContainText('Nothing was charged');
  expect(shop.called).toEqual(['quote_order', 'place_order']);
});

test('the kept conversation can be checked by the evaluation checker', async ({ page, shop }) => {
  const { checkAnswer } = await import('../eval/check.ts');
  shop.play(orderScript());
  await reachApproval(page);
  await page.reload();
  const turn = await page.evaluate(() => {
    const key = Object.keys(sessionStorage).find((name) => name.startsWith('aiconnect:chat:'))!;
    return JSON.parse(sessionStorage.getItem(key)!).turns[0] as { question: string; answer: string; tools: { result: string }[] };
  });
  expect(turn.question).toBe(QUOTE_QUESTION);
  expect(checkAnswer(turn.answer, turn.tools.map((tool) => tool.result), { expect: [190_000] }).pass).toBe(true);
});
