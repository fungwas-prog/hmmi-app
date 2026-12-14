import { expect, test, type Browser, type Page } from '@playwright/test';
import { grant, makeAdmin, readAll, seedPeople } from './helpers';

test.beforeAll(async () => {
  await seedPeople({ 'p-admin': 'Pat Admin', 'p-dan': 'Dan Deacon', 'p-eli': 'Eli Elder' });
  await makeAdmin('pat@example.com', 'p-admin');
  await grant('pat@example.com', 'dan@example.com', 'p-dan', ['deacon']);
  await grant('pat@example.com', 'eli@example.com', 'p-eli', ['elder']);
});

async function open(browser: Browser, baseURL: string | undefined, email: string): Promise<Page> {
  const page = await (await browser.newContext({ baseURL })).newPage();
  await page.goto('/');
  await page.waitForFunction(() => '__hmmiTestSignIn' in window);
  await page.evaluate(
    (e) => (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn(e),
    email,
  );
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'More' }).click();
  await page.getByRole('button', { name: 'Deacons', exact: true }).click();
  await expect(page.getByText('Recorded value')).toBeVisible();
  return page;
}

test('a Deacon keeps the register, plans a repair, sends it as a cash request and marks it repaired', async ({
  browser,
}, info) => {
  const dan = await open(browser, info.project.use.baseURL, 'dan@example.com');
  await dan.getByRole('button', { name: '+ Add item' }).click();
  const dlg = dan.getByRole('dialog', { name: 'New item' });
  await dlg.getByLabel('Item').fill('Mixer (Yamaha MG10)');
  await dlg.getByRole('combobox', { name: 'Category' }).selectOption('Sound & media');
  await dlg.getByLabel('Where it is kept').fill('Main hall');
  await dlg.getByRole('combobox', { name: 'Condition' }).selectOption('Needs repair');
  await dlg.getByLabel('Value each (K)').fill('4000');
  await dlg.getByRole('button', { name: 'Save' }).dispatchEvent('click');
  const item = dan.getByTestId('asset').filter({ hasText: 'Mixer' });
  await expect(item).toContainText('Needs repair');
  await expect(dan.getByRole('tab', { name: 'Needs attention (1)' })).toBeVisible();
  await item.getByRole('button', { name: '📷 Photos' }).click();
  await item
    .getByLabel('Photo', { exact: true })
    .setInputFiles({
      name: 'mixer.png',
      mimeType: 'image/png',
      buffer: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
        'base64',
      ),
    });
  await expect(item.getByRole('img', { name: 'mixer.png' })).toBeVisible();

  await item.getByRole('button', { name: '🗓 Plan repair / replacement' }).click();
  const plan = dan.getByRole('dialog', { name: /Plan for Mixer/ });
  await plan.getByLabel('Estimated cost (K)').fill('450');
  await plan.getByLabel('Note').fill('2 quotes');
  await plan.getByRole('button', { name: 'Save plan' }).dispatchEvent('click');
  await expect(item).toContainText('Repair · K 450.00');

  await item.getByRole('button', { name: '💵 Turn into cash request' }).click();
  await item.getByRole('button', { name: 'Tap again to send' }).click();
  await expect(item).toContainText(/Cash request REQ-\d{4}-\w{5}/);
  await expect
    .poll(async () => (await readAll('expenseRequests')).map((d) => d.data))
    .toEqual([
      expect.objectContaining({
        purpose: 'Repair: Mixer (Yamaha MG10) (2 quotes)',
        amount: 450,
        department: 'Deacons',
        status: 'submitted',
      }),
    ]);

  await item.getByRole('button', { name: '✓ Repaired' }).click();
  await expect(item).toContainText('Good');

  // Elders see the register but do not change it.
  const eli = await open(browser, info.project.use.baseURL, 'eli@example.com');
  await expect(eli.getByTestId('asset').filter({ hasText: 'Mixer' })).toBeVisible();
  await expect(eli.getByRole('button', { name: '+ Add item' })).toHaveCount(0);
  await expect(eli.getByRole('button', { name: '✏️ Edit' })).toHaveCount(0);
});
