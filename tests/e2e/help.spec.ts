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
