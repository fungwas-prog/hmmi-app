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
