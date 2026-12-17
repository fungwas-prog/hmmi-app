import { expect, test, type Browser, type Page } from '@playwright/test';
import { grant, makeAdmin, readAll, seedPeople } from './helpers';

test.beforeAll(async () => {
  await seedPeople({ 'p-admin': 'Pat Admin', 'p-tess': 'Tess Treasurer', 'p-dee': 'Dee Deacon' });
  await makeAdmin('pat@example.com', 'p-admin');
  await grant('pat@example.com', 'tess@example.com', 'p-tess', ['treasurer']);
  await grant('pat@example.com', 'dee@example.com', 'p-dee', ['deacon']);
});

async function as(browser: Browser, baseURL: string | undefined, email: string): Promise<Page> {
  const ctx = await browser.newContext({ baseURL });
  await ctx.grantPermissions(['notifications']);
  const page = await ctx.newPage();
  await page.goto('/');
  await page.waitForFunction(() => '__hmmiTestSignIn' in window);
  await page.evaluate(
    (e) => (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn(e),
    email,
  );
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  return page;
}

async function more(page: Page) {
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'More' }).click();
}

test('the Treasurer turns on notifications and is told of a new request for money', async ({ browser }, info) => {
  const base = info.project.use.baseURL;
  const tess = await as(browser, base, 'tess@example.com');
  await more(tess);
  await tess.getByRole('button', { name: 'Turn on notifications' }).click();
  await expect(tess.getByRole('status').filter({ hasText: 'Notifications are on for this phone.' })).toBeVisible();
  await expect(tess.getByRole('button', { name: 'Turn off on this phone' })).toBeVisible();

  // Dee asks for money; the server tells the Treasury (in the emulators, it records who).
  const dee = await as(browser, base, 'dee@example.com');
  await more(dee);
  await dee.getByRole('button', { name: 'Approvals' }).click();
  await dee.getByRole('button', { name: '+ Raise a request' }).click();
  const dlg = dee.getByRole('dialog', { name: 'Raise a request' });
  await dlg.getByLabel('What the money is for').fill('Candles for Communion');
  await dlg.getByLabel('Amount (K)').fill('80');
  await dlg.getByRole('button', { name: 'Raise request' }).click();
  await expect
    .poll(async () => (await readAll('pushLog')).find((d) => d.id.endsWith('_submitted-0'))?.data.to, {
      timeout: 30_000,
    })
    .toEqual([expect.stringMatching(/^emulator-/)]);

  // A link from a notification opens its screen.
  await tess.goto('/?tab=expenses');
  await expect(tess.getByTestId('request').filter({ hasText: 'Candles for Communion' })).toBeVisible();
});
