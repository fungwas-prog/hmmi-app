import { expect, test, type Browser, type Page } from '@playwright/test';
import { grant, makeAdmin, seedPeople } from './helpers';

test.beforeAll(async () => {
  await seedPeople(
    { 'p-admin': 'Pat Admin', 'p-mo': 'Mo Member' },
    // A meeting held every day, so there is a service today whatever the date.
    { 'config/meetings': { meetings: [{ name: 'Daily Prayer', slug: 'daily-prayer', days: [0, 1, 2, 3, 4, 5, 6] }] } },
  );
  await makeAdmin('pat@example.com', 'p-admin');
  await grant('pat@example.com', 'mo@example.com', 'p-mo', ['member']);
});

async function as(browser: Browser, baseURL: string | undefined, email: string): Promise<Page> {
  const page = await (await browser.newContext({ baseURL })).newPage();
  await page.goto('/');
  await page.waitForFunction(() => '__hmmiTestSignIn' in window);
  await page.evaluate(
    (e) => (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn(e),
    email,
  );
  return page;
}

test('Elders put people on duty; Home shows today’s service and tells you when you serve', async ({
  browser,
}, info) => {
  const pat = await as(browser, info.project.use.baseURL, 'pat@example.com');
  // Until the church's own meetings arrive, Home shows the usual ones (two on some Saturdays).
  const card = pat.getByTestId('today-card').filter({ hasText: 'Daily Prayer' });
  await expect(card).toContainText('Today · Daily Prayer', { timeout: 20_000 });
  await card.getByRole('button', { name: /Set who is on duty/ }).click();
  const dlg = pat.getByRole('dialog');
  await dlg.getByLabel('Preacher: names').fill('Apostle Phiri');
  await dlg.getByLabel('Ushers: names').fill('Mo, Uma');
  await dlg.getByRole('button', { name: '+ Another duty' }).click();
  await dlg.getByLabel('Duty', { exact: true }).fill('Choir');
  await dlg.getByLabel('Choir: names').fill('Youth choir');
  await dlg.getByRole('button', { name: 'Save' }).click();
  await expect(card).toContainText('Apostle Phiri');
  await expect(card).toContainText('Youth choir');

  const mo = await as(browser, info.project.use.baseURL, 'mo@example.com');
  const moCard = mo.getByTestId('today-card').filter({ hasText: 'Daily Prayer' });
  await expect(moCard).toContainText('You are on duty: Ushers');
  await expect(moCard.getByRole('button', { name: /who is on duty/ })).toHaveCount(0);
});
