import { expect, test, type Page } from '@playwright/test';
import { grant, makeAdmin, seedPeople } from './helpers';

test.beforeAll(async () => {
  await seedPeople({ 'p-admin': 'Pat Admin', 'p-usher': 'Uma Usher' });
  await makeAdmin('pat@example.com', 'p-admin');
  await grant('pat@example.com', 'uma@example.com', 'p-usher', ['usher']);
});

async function openBible(page: Page) {
  await page.goto('/');
  await page.waitForFunction(() => '__hmmiTestSignIn' in window);
  await page.evaluate(() =>
    (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn('uma@example.com'),
  );
  // Ushers have five tabs; the Bible is under More.
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'More' }).click();
  await page.getByRole('button', { name: 'Bible', exact: true }).click();
}

async function goTo(page: Page, ref: string) {
  await page.getByRole('button', { name: /▾$/ }).click();
  await page.getByPlaceholder('Type e.g. John 3:16, Ps 23, 1 Cor 13').fill(ref);
  await page.getByRole('button', { name: 'Go' }).click();
}

test('read a chapter, with the words of Christ in red, and move around', async ({ page }) => {
  await openBible(page);
  await expect(page.locator('#bb-title')).toHaveText('John 3');
  await expect(page.locator('#v16')).toContainText('For God so loved the world');
  await expect(page.locator('#v3 .wj').first()).toBeVisible();

  await goTo(page, 'Ps 23');
  await expect(page.locator('#bb-title')).toHaveText('Psalms 23');
  await expect(page.locator('#v1')).toContainText('shepherd');

  await page.getByRole('button', { name: 'Next chapter' }).click();
  await expect(page.locator('#bb-title')).toHaveText('Psalms 24');

  await page.getByRole('combobox', { name: 'Translation' }).selectOption('BSB');
  await expect(page.locator('#v1')).toContainText('The earth is the LORD’s');
});

test('after saving the KJV once, the Bible works with no network (Phase 2 gate)', async ({ page, context }) => {
  await openBible(page);
  await page.getByText(/On this phone: \d+ of 66 books \(KJV\)/).click();
  await page.getByRole('button', { name: /Save the KJV for offline/ }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved on this phone for offline use' })).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.getByText('On this phone: 66 of 66 books (KJV)')).toBeVisible();
  await page.waitForFunction(async () => !!(await navigator.serviceWorker?.ready));

  await context.setOffline(true);
  await page.reload();
  // The app reopens on the Bible.
  await goTo(page, 'Rev 22');
  await expect(page.locator('#bb-title')).toHaveText('Revelation 22');
  await expect(page.locator('#v21')).toContainText('The grace of our Lord Jesus Christ');
  await context.setOffline(false);
});

test('tap verses to select them, then copy, share or read them', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openBible(page);
  await goTo(page, 'John 3');
  await page.getByRole('button', { name: 'Verse 16', exact: true }).click();
  await page.getByRole('button', { name: 'Verse 17', exact: true }).click();
  const bar = page.getByRole('toolbar', { name: 'Selected verses' });
  await expect(bar).toContainText('John 3:16–17');
  await expect(page.getByRole('button', { name: 'Verse 16', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await bar.getByRole('button', { name: 'Copy' }).click();
  await expect(bar.getByRole('status')).toHaveText('Copied');
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toMatch(/^John 3:16–17 \(KJV\)\n16 For God so loved the world/);
  // Tap again to leave a verse out; Clear empties the selection.
  await page.getByRole('button', { name: 'Verse 16', exact: true }).click();
  await expect(bar).toContainText('John 3:17');
  await bar.getByRole('button', { name: '✕ Clear' }).click();
  await expect(bar).toHaveCount(0);
});

test('the chapter arrows stay in reach, and a swipe turns the chapter', async ({ page }) => {
  await openBible(page);
  const nav = page.getByTestId('bible-nav');
  const title = page.locator('#bb-title');
  await expect(title).toHaveText('John 3');
  for (const v of ['#v20', '#v36']) {
    await page.locator(v).evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await expect(nav.getByRole('button', { name: 'Next chapter' })).toBeInViewport({ ratio: 1 });
    await expect(nav.getByRole('button', { name: 'Previous chapter' })).toBeInViewport({ ratio: 1 });
  }
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/nav.png`, scale: 'css' });
  // The list of books opens over the page, wherever one is.
  await nav.getByRole('button', { name: /▾$/ }).click();
  await expect(page.getByPlaceholder('Type e.g. John 3:16, Ps 23, 1 Cor 13')).toBeInViewport({ ratio: 1 });
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/picker.png`, scale: 'css' });
  await nav.getByRole('button', { name: /▾$/ }).click();

  // Real touches, as a finger makes them.
  const cdp = await page.context().newCDPSession(page);
  const swipe = async (x1: number, y1: number, x2: number, y2: number) => {
    const at = (x: number, y: number) => ({ touchPoints: [{ x, y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', ...at(x1, y1) });
    for (let i = 1; i <= 6; i++)
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        ...at(x1 + ((x2 - x1) * i) / 6, y1 + ((y2 - y1) * i) / 6),
      });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  await swipe(320, 400, 80, 410);
  await expect(title).toHaveText('John 4');
  // A new chapter begins at its beginning, and nothing was selected on the way.
  await expect(page.locator('#v1')).toBeInViewport();
  await expect(page.locator('.chosen')).toHaveCount(0);
  await swipe(80, 400, 320, 390);
  await expect(title).toHaveText('John 3');
  // Scrolling, or the phone's own swipe from the edge, turns nothing.
  await swipe(200, 500, 230, 250);
  await swipe(5, 400, 300, 400);
  await expect(title).toHaveText('John 3');
  // Back from John 1: the last chapter of Luke, from its beginning.
  await goTo(page, 'John 1');
  await swipe(80, 400, 320, 400);
  await expect(title).toHaveText('Luke 24');

  if (process.env.SHOTS)
    for (const [n, width, height] of [
      ['land', 844, 390],
      ['desk', 1280, 800],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.locator('#v20').evaluate((e) => e.scrollIntoView({ block: 'center' }));
      await page.screenshot({ path: `${process.env.SHOTS}/${n}.png`, scale: 'css' });
    }
});
