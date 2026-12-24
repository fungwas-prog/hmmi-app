import { expect, test } from '@playwright/test';
import { grant, makeAdmin, openTab, seedPeople } from './helpers';

test.beforeAll(async () => {
  await seedPeople({ 'p-admin': 'Pat Admin', 'p-usher': 'Uma Usher' });
  await makeAdmin('pat@example.com', 'p-admin');
  await grant('pat@example.com', 'uma@example.com', 'p-usher', ['usher']);
});

test('the “?” on each page shows that page’s help, and leads to the whole guide', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => '__hmmiTestSignIn' in window);
  await page.evaluate(() =>
    (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn('uma@example.com'),
  );
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();

  await openTab(page, 'Check-In');
  await page.getByRole('button', { name: 'Help for this page' }).click();
  let help = page.getByRole('dialog', { name: 'Help: Check-In' });
  await expect(help).toContainText('Add an activity');
  await page.keyboard.press('Escape');

  await openTab(page, 'Register');
  await page.getByRole('button', { name: 'Help for this page' }).click();
  help = page.getByRole('dialog', { name: 'Help: Register' });
  await expect(help.getByTestId('page-help')).toBeVisible();
  await help.getByRole('button', { name: 'The whole guide' }).click();
  await expect(page.getByRole('heading', { name: 'How to use the app' })).toBeVisible();
});

test('the Planner’s “?” has a how-to video, played only when asked for', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => '__hmmiTestSignIn' in window);
  await page.evaluate(() =>
    (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn('pat@example.com'),
  );
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  await page.goto('/?tab=planner');
  await page.getByRole('button', { name: 'Help for this page' }).click();
  const help = page.getByRole('dialog', { name: 'Help: Planner' });
  // Nothing is fetched until it is asked for.
  const asked: string[] = [];
  page.on('request', (r) => r.url().endsWith('/help/planner.mp4') && asked.push(r.url()));
  await expect(help.getByRole('button', { name: /Watch the video: How to use the Planner/ })).toBeVisible();
  expect(asked).toEqual([]);
  await help.getByRole('button', { name: /Watch the video/ }).click();
  const video = help.locator('video');
  await expect(video).toHaveAttribute('src', '/help/planner.mp4');
  await expect.poll(async () => (await page.request.head('/help/planner.mp4')).status()).toBe(200);
});

test('Approvals’ “?” has the money how-to video, and Finance’s too', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => '__hmmiTestSignIn' in window);
  await page.evaluate(() =>
    (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn('pat@example.com'),
  );
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  for (const [tab, title] of [
    ['expenses', 'Approvals'],
    ['finance', 'Finance'],
  ]) {
    await page.goto(`/?tab=${tab}`);
    await page.getByRole('button', { name: 'Help for this page' }).click();
    const help = page.getByRole('dialog', { name: `Help: ${title}` });
    await help.getByRole('button', { name: /Watch the video: Receipts, approvals and payments/ }).click();
    await expect(help.locator('video')).toHaveAttribute('src', '/help/finance.mp4');
    await page.keyboard.press('Escape');
    // (The dialog's Back step is taken away before the next page is loaded.)
    await expect(help).toHaveCount(0);
    await page.waitForTimeout(400);
  }
  await expect.poll(async () => (await page.request.head('/help/finance.mp4')).status()).toBe(200);
});
