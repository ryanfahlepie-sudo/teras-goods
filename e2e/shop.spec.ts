import { ask, expect, openChat, orderScript, QUOTE_QUESTION, test } from './playedGateway.ts';
import type { Answer, Call, Message } from './playedGateway.ts';
import type { Page } from '@playwright/test';

// Set SHOTS_DIR to keep a screenshot of each screen.
async function shot(page: Page, name: string) {
  const dir = process.env.SHOTS_DIR;
  if (dir) await page.screenshot({ path: `${dir}/${test.info().project.name}-${name}.png` });
}

// No element of the page or the open panel may reach past the screen's edge.
async function fitsTheScreen(page: Page) {
  const wide = await page.evaluate(() => ({
    page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    boxes: [...document.querySelectorAll('.quote, .aic-approval, .store-grid li, .ship')]
      .filter((el) => el.getBoundingClientRect().width > 0)
      .filter((el) => el.getBoundingClientRect().right > document.documentElement.clientWidth + 0.5
        || el.scrollWidth > el.clientWidth + 1).length,
  }));
  expect(wide).toEqual({ page: 0, boxes: 0 });
}

test('T11: the store lists 8 products and 8 cities and does not scroll sideways', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mugs, coffee and brewing gear');
  await expect(page.getByText('This is a sample store')).toBeVisible();
  await expect(page.locator('.store-grid li')).toHaveCount(8);
  await expect(page.locator('.store-grid li', { hasText: 'Toraja' })).toContainText('Sold out');
  await expect(page.locator('.ship tbody tr')).toHaveCount(8);
  await fitsTheScreen(page);
  await shot(page, '1-store');
});

test('T11: the empty chat, the price, the approval and the order fit the screen', async ({ page, shop }) => {
  const before = 'I will place the order for two stoneware mugs to Bandung, Rp 190.000 in total.';
  const script = orderScript();
  const order = script['Yes, order them'] as (messages: Message[]) => Answer;
  shop.play({ ...script, 'Yes, order them': (messages) => ({ ...(order(messages) as { calls: Call[] }), text: before }), 'tool:o1': (messages) => {
    const number = /TG-[0-9A-F]{6}/.exec(String(messages.at(-1)!.content))![0];
    return `Your demo order ${number} is placed. Nothing was charged.`;
  } });
  await page.goto('/');
  await openChat(page);
  const panel = page.getByRole('dialog');
  await expect(panel.getByText('Ask about products, stock or shipping')).toBeVisible();
  await expect(panel.locator('.aic-suggestions button, .aic-suggestion')).toHaveCount(3);
  const width = (await panel.boundingBox())!.width;
  if (test.info().project.name === 'phone') expect(width).toBeCloseTo(360, 0);
  else expect(width).toBeLessThan(720);
  await fitsTheScreen(page);
  await shot(page, '2-chat-empty');

  await ask(page, QUOTE_QUESTION);
  await expect(panel.locator('.quote')).toBeVisible();
  await fitsTheScreen(page);
  await shot(page, '3-price');

  await ask(page, 'Yes, order them');
  const card = page.locator('.aic-approval[data-state="pending"]');
  await expect(card.getByRole('button', { name: 'Approve', exact: true })).toBeEnabled();
  await expect(card.locator('.quote')).toBeVisible();
  // The price arrives after the card: both buttons must still be on screen, with no scrolling by the visitor.
  for (const name of ['Approve', 'Decline']) {
    await expect(card.getByRole('button', { name, exact: true })).toBeInViewport({ ratio: 1 });
  }
  // And the sentence under the card is not hidden behind the question box.
  await expect(page.getByText(before)).toBeInViewport({ ratio: 1 });
  // The store's green, not the chat's default accent.
  await expect(card.getByRole('button', { name: 'Approve', exact: true })).toHaveCSS('background-color', 'rgb(31, 95, 74)');
  await fitsTheScreen(page);
  await shot(page, '4-approval');
  await card.getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(page.locator('.aic-answer').last()).toContainText('TG-');
  await fitsTheScreen(page);
  await shot(page, '5-done');
});

test('T3, T2: a city that is not served and a sold out product are explained', async ({ page, shop }) => {
  const question = 'Can you send the Toraja coffee to Kupang?';
  shop.play({
    [question]: { calls: [
      { id: 'k1', name: 'quote_order', arguments: { items: [{ productId: 'toraja-beans', quantity: 1 }], city: 'Bandung' } },
      { id: 'k2', name: 'quote_order', arguments: { items: [{ productId: 'dripper', quantity: 1 }], city: 'Kupang' } },
    ] },
    'tool:k2': 'The store does not ship to Kupang, and the Toraja beans are sold out.',
  });
  await page.goto('/');
  await openChat(page);
  await ask(page, question);
  await expect(page.locator('.aic-answer').last()).toContainText('does not ship to Kupang');
  await expect(page.locator('.quote')).toHaveCount(0);
  expect(shop.toolResult('k1')).toContain('insufficient_stock');
  expect(shop.toolResult('k2')).toContain('unknown_city');
  await fitsTheScreen(page);
  await shot(page, '6-refused');
});
