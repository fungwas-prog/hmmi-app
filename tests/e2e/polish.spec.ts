import { expect, test, type Page } from '@playwright/test';
import { grant, makeAdmin, openTab, roll, seedPeople } from './helpers';

// Things to try out: the floating + button, swiping to check in, reading mode, and the
// computer layouts of Approvals, Care and Messages.
test.beforeAll(async () => {
  await seedPeople(
    { ...roll(30), 'p-admin': 'Pat Admin', 'p-uma': 'Uma Usher', 'p-bw': 'Bwalya Member' },
    {
      'config/meetings': { meetings: [{ name: 'Daily Prayer', slug: 'daily-prayer', days: [0, 1, 2, 3, 4, 5, 6] }] },
      'plans/ov': {
        title: 'Overnight',
        kind: 'event',
        status: 'planning',
        date: '2027-12-31',
        open: true,
        members: { 'p-bw': { name: 'Bwalya Member', role: 'Helper', rights: [] } },
        memberIds: ['p-bw'],
      },
      'plans/ov/tasks/order': { title: 'Order of service', type: 'general', order: 10, done: false, whoIds: ['p-bw'] },
      'plans/ov/tasks/sound': { title: 'Sound', type: 'general', order: 20, done: false },
    },
  );
  await makeAdmin('pat@example.com', 'p-admin');
  await grant('pat@example.com', 'uma@example.com', 'p-uma', ['usher']);
  await grant('pat@example.com', 'bw@example.com', 'p-bw', ['member']);
});

const SHOTS = process.env.SHOTS;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
};
async function signIn(page: Page, email: string) {
  await page.goto('/');
  await page.waitForFunction(() => '__hmmiTestSignIn' in window);
  await page.evaluate(
    (e) => (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn(e),
    email,
  );
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
}

test('on a phone the + button floats, and a row swiped to the right is checked in', async ({ page }) => {
  await signIn(page, 'uma@example.com');
  await openTab(page, 'People');
  const add = page.getByRole('button', { name: '+ Member / Visitor' });
  await expect(add).toHaveCSS('position', 'fixed');
  await shot(page, 't-fab');
  await add.click();
  await expect(page.getByRole('dialog', { name: 'Add a member or visitor' })).toBeVisible();
  await page.keyboard.press('Escape');

  await openTab(page, 'Check-In');
  const row = page.getByTestId('row').filter({ hasText: 'Grace Banda 0' });
  await expect(row).toBeVisible();
  // A finger across the row, left to right.
  await row.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const touch = (x: number) => new Touch({ identifier: 1, target: el, clientX: r.left + x, clientY: r.top + 20 });
    const send = (type: string, x: number, lifted = false) =>
      el.dispatchEvent(
        new TouchEvent(type, {
          bubbles: true,
          touches: lifted ? [] : [touch(x)],
          changedTouches: [touch(x)],
        }),
      );
    send('touchstart', 60);
    for (const x of [80, 110, 150, 190]) send('touchmove', x);
    send('touchend', 190, true);
  });
  await expect(page.getByRole('status').filter({ hasText: 'Grace Banda 0 checked in' })).toBeVisible();
  await expect(page.getByTestId('here-count')).toHaveText('1', { timeout: 20_000 });
});

test('reading mode puts the bars away while scrolling down, and brings them back', async ({ page }) => {
  await signIn(page, 'uma@example.com');
  await openTab(page, 'Bible');
  const bar = page.getByTestId('bible-nav');
  await expect(bar).toBeVisible();
  await page.getByRole('button', { name: 'Reading mode' }).click();
  await expect(page.getByRole('button', { name: 'Reading mode: on' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.bible .text')).toContainText(/\w{3}/);
  await page.evaluate(() => scrollTo(0, 500));
  await page.waitForTimeout(150);
  await page.evaluate(() => scrollTo(0, 900));
  await expect(page.locator('body')).toHaveClass(/immerse/);
  await expect(bar).toHaveCSS('opacity', '0');
  await shot(page, 't-reading');
  await page.evaluate(() => scrollTo(0, 700));
  await expect(page.locator('body')).not.toHaveClass(/immerse/);
  await expect(bar).toHaveCSS('opacity', '1');
  // Off again: nothing is put away.
  await page.getByRole('button', { name: 'Reading mode: on' }).click();
  await page.evaluate(() => scrollTo(0, 1200));
  await expect(page.locator('body')).not.toHaveClass(/immerse/);
});

test('on a computer, Messages and Approvals use the width', async ({ browser }, info) => {
  const page = await (
    await browser.newContext({ baseURL: info.project.use.baseURL, viewport: { width: 1366, height: 800 } })
  ).newPage();
  await signIn(page, 'pat@example.com');
  await openTab(page, 'Messages');
  // The message on the left, the names beside it.
  const lefts = () =>
    page
      .locator('section.messages > .panel')
      .evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().left)));
  await expect.poll(async () => ((await lefts())[1] ?? 0) - ((await lefts())[0] ?? 0)).toBeGreaterThan(300);
  await shot(page, 't-messages');
  await openTab(page, 'Approvals');
  await expect(page.getByRole('button', { name: '+ Raise a request' })).toHaveCSS('position', 'static');
  await shot(page, 't-approvals');
  await openTab(page, 'Care');
  await shot(page, 't-care');
  await openTab(page, 'Home');
  await page.waitForTimeout(800);
});

test('a look chosen under More changes the app at once and stays', async ({ page }) => {
  await signIn(page, 'uma@example.com');
  const html = page.locator('html');
  const bar = page.locator('.shell > header');
  await expect(bar).toHaveCSS('background-color', 'rgb(26, 86, 168)');
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'More' }).click();
  const looks = page.getByRole('radiogroup', { name: 'Look' });
  for (const [name, id, colour] of [
    ['Light and airy', 'airy', 'rgb(255, 255, 255)'],
    ['Bold and joyful', 'bold', 'rgb(59, 53, 201)'],
    ['Warm and reverent', 'warm', 'rgb(35, 45, 122)'],
  ] as const) {
    await looks.getByRole('radio', { name: new RegExp(name) }).click();
    await expect(html).toHaveAttribute('data-theme', id);
    await expect(bar).toHaveCSS('background-color', colour);
    await shot(page, `look-${id}-more`);
    if (SHOTS) {
      await openTab(page, 'Home');
      await page.waitForTimeout(1500);
      await shot(page, `look-${id}-home`);
      await openTab(page, 'Check-In');
      await page.waitForTimeout(1200);
      await shot(page, `look-${id}-checkin`);
      await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'More' }).click();
    }
  }
  // Headings take the look's own lettering, kept with the app.
  await expect(page.getByRole('heading', { name: 'Look' })).toHaveCSS('font-family', /Fraunces/);
  // It is still there after the app is opened again, and Classic puts everything back.
  await page.reload();
  await expect(html).toHaveAttribute('data-theme', 'warm');
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'More' }).click();
  await page.getByRole('radio', { name: /Classic/ }).click();
  await expect(html).not.toHaveAttribute('data-theme');
  await expect(bar).toHaveCSS('background-color', 'rgb(26, 86, 168)');
});

test('the person responsible for a card adds cards to it', async ({ browser }, info) => {
  const open = async (email: string, w = 1366, h = 800) => {
    const p = await (
      await browser.newContext({ baseURL: info.project.use.baseURL, viewport: { width: w, height: h } })
    ).newPage();
    await signIn(p, email);
    await openTab(p, 'Planner');
    return p;
  };
  // Whoever keeps the plan opens the Planner: who may change each card is put right.
  const pat = await open('pat@example.com', 1920, 1000);
  await expect(pat.getByTestId('card').filter({ hasText: 'Order of service' })).toBeVisible();
  await pat
    .getByTestId('card')
    .filter({ hasText: 'Order of service' })
    .getByRole('button', { name: /^Order of service/ })
    .click();
  await pat.getByRole('button', { name: 'Details for Order of service' }).click();
  // On a wide screen the Details pane keeps inside the page.
  const over = await pat.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(over).toBeLessThanOrEqual(0);
  await shot(pat, 't-wide-details');

  const bw = await open('bw@example.com');
  // A helper lands on their own jobs; the cards are one tap away.
  // From My jobs: her card takes new cards as fast as she types them (Enter adds, and waits for the next).
  const mine = bw.getByTestId('my-job').filter({ hasText: 'Order of service' });
  await mine.getByRole('button', { name: '+ Add to Order of service' }).click();
  for (const t of ['Welcome', 'Announcements']) {
    await bw.getByLabel('New card name').fill(t);
    await bw.getByLabel('New card name').press('Enter');
  }
  await expect(mine.getByRole('status')).toContainText('2 added');
  await mine.getByRole('button', { name: 'Finished' }).click();
  await expect(mine.getByRole('button', { name: '2 cards inside ›' })).toBeVisible();
  await bw.getByRole('button', { name: 'See the event as cards ›' }).click();
  const order = bw.getByTestId('card').filter({ hasText: 'Order of service' }).first();
  await expect(order).toBeVisible();
  await order.getByRole('button', { name: /^Order of service/ }).click();
  await order.getByRole('button', { name: '+ Add to Order of service' }).click();
  await bw.getByLabel('New card name').fill('Opening hymn');
  await bw.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(bw.getByTestId('card').filter({ hasText: 'Opening hymn' }).last()).toBeVisible();
  // It reached the church's copy, and she is not let into cards that are not hers.
  await expect(pat.getByTestId('card').filter({ hasText: 'Opening hymn' }).last()).toBeVisible({ timeout: 15_000 });
  await expect(bw.getByTestId('card').filter({ hasText: 'Sound' })).toHaveCount(0);
  // Given another card later, she can add to that one too (no need to open the Planner again).
  await pat.getByRole('button', { name: '← Back to planner' }).click();
  const sound = pat.getByTestId('card').filter({ hasText: 'Sound' }).first();
  await sound.getByRole('button', { name: /^Sound/ }).click();
  await sound.getByLabel('Who is responsible?').fill('Bwalya Member');
  await sound.getByLabel('Who is responsible?').press('Enter');
  const hers = bw.getByTestId('card').filter({ hasText: 'Sound' }).first();
  await expect(hers).toBeVisible({ timeout: 15_000 });
  await hers.getByRole('button', { name: /^Sound/ }).click();
  await expect(hers.getByRole('button', { name: '+ Add to Sound' })).toBeVisible({ timeout: 15_000 });
});
