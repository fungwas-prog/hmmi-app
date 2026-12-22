import { expect, test, type Page } from '@playwright/test';
import { grant, makeAdmin, openTab, roll, seedPeople } from './helpers';

// Things to try out: the floating + button, swiping to check in, reading mode, and the
// computer layouts of Approvals, Care and Messages.
test.beforeAll(async () => {
  await seedPeople(
    { ...roll(30), 'p-admin': 'Pat Admin', 'p-uma': 'Uma Usher' },
    { 'config/meetings': { meetings: [{ name: 'Daily Prayer', slug: 'daily-prayer', days: [0, 1, 2, 3, 4, 5, 6] }] } },
  );
  await makeAdmin('pat@example.com', 'p-admin');
  await grant('pat@example.com', 'uma@example.com', 'p-uma', ['usher']);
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
  await expect(page.getByTestId('here-count')).toHaveText('1');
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
