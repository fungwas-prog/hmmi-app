import { expect, test, type Locator, type Page } from '@playwright/test';
import { grant, makeAdmin, readAll, seedPeople, openTab } from './helpers';

test.beforeAll(async () => {
  await seedPeople(
    { 'p-admin': 'Pat Admin', 'p-tina': 'Tina Treasurer', 'p-uma': 'Uma Usher' },
    {
      'people/p-ann': { name: 'Ann Banda', kind: 'member', familyId: 'f-banda', phone: '0977 123456' },
      'people/p-ben': { name: 'Ben Banda', kind: 'member', familyId: 'f-banda', phone: null },
      'families/f-banda': { name: 'Banda family' },
    },
  );
  await makeAdmin('pat@example.com', 'p-admin');
  await grant('pat@example.com', 'tina@example.com', 'p-tina', ['treasurer']);
  await grant('pat@example.com', 'uma@example.com', 'p-uma', ['usher']);
});

/**
 * Presses a button in a dialog's sticky Save/Cancel bar. Playwright's own click scrolls
 * the dialog first, which shifts the sticky bar under its pointer; a tap does not.
 */
const press = (button: Locator) => button.dispatchEvent('click');

async function signIn(page: Page, email: string) {
  await page.goto('/');
  await page.waitForFunction(() => '__hmmiTestSignIn' in window);
  await page.evaluate(
    (e) => (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn(e),
    email,
  );
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
}

async function view(page: Page, name: string) {
  await page
    .getByRole('navigation', { name: 'Parts of Finance' })
    .getByRole('button', { name: new RegExp(`^${name}`) })
    .click();
}

test('the Treasury records receipts and a collection; a second Treasurer approves or voids', async ({
  page,
  browser,
}, info) => {
  await signIn(page, 'tina@example.com');
  await openTab(page, 'Finance');
  await view(page, 'Receipts');

  // A member's tithe, then a visitor's offering: the form stays open for the next person.
  await page.getByRole('button', { name: '+ Receipt' }).click();
  const dlg = page.getByRole('dialog', { name: 'New receipt' });
  await dlg.getByLabel("Giver (a member, or type a visitor's name)").fill('Ann Banda');
  await dlg.getByLabel('Category').selectOption('Tithes');
  await dlg.getByLabel('Amount (K)').fill('150');
  await press(dlg.getByRole('button', { name: 'Save receipt' }));
  await expect(dlg.getByRole('status')).toContainText(/Receipt R\d{4}-\w{5} for Ann Banda saved · K 150\.00/);
  await expect(dlg.getByRole('link', { name: 'Send on WhatsApp' })).toHaveAttribute('href', /wa\.me\/260977123456/);

  await dlg.getByLabel("Giver (a member, or type a visitor's name)").fill('Visiting Friend');
  await dlg.getByLabel('Category').selectOption('General Offering');
  await dlg.getByLabel('Amount (K)').fill('20');
  await press(dlg.getByRole('button', { name: 'Save receipt' }));
  await expect(dlg.getByRole('status')).toContainText('for Visiting Friend saved · K 20.00');

  // A family that gives its tithe together.
  await dlg.getByLabel('Category').selectOption('Tithes');
  await dlg.getByRole('radio', { name: 'Whole family' }).check();
  await dlg.getByRole('combobox', { name: 'Family', exact: true }).selectOption({ label: 'Banda family' });
  await dlg.getByLabel('Amount (K)').fill('500');
  await dlg.getByLabel('Amount (K)').press('Enter');
  await expect(dlg.getByRole('status')).toContainText('for Banda family saved · K 500.00');
  await press(dlg.getByRole('button', { name: 'Done' }));

  // The counted offering, by two people.
  await page.getByRole('button', { name: '+ Collection' }).click();
  const col = page.getByRole('dialog', { name: 'New collection (counted offering)' });
  await col.getByLabel('Amount (K)').fill('1,250.50');
  await col.getByLabel('Counted by').fill('Tina Treasurer');
  await col.getByLabel('Verified by').fill('Tina Treasurer');
  await press(col.getByRole('button', { name: 'Save collection' }));
  await expect(col.getByRole('alert')).toHaveText('The person who verifies should not be the one who counted');
  await col.getByLabel('Verified by').fill('Ben Banda');
  await press(col.getByRole('button', { name: 'Save collection' }));
  await expect(page.getByRole('status').last()).toContainText('saved · K 1,250.50');

  await expect(page.getByTestId('income')).toHaveText('K 1,920.50');
  await expect(page.getByTestId('entry')).toHaveCount(4);
  await expect(page.getByText('Waiting for a second Treasurer')).toHaveCount(4);
  await expect(page.getByRole('button', { name: '✓ Approve' })).toHaveCount(0);
  await expect.poll(async () => (await readAll('contributions')).length).toBe(4);

  // A second Treasurer (an Admin) reviews them.
  const ctx = await browser.newContext({ baseURL: info.project.use.baseURL });
  const pat = await ctx.newPage();
  await signIn(pat, 'pat@example.com');
  await openTab(pat, 'Finance');
  await view(pat, 'Receipts');
  await expect(pat.getByText('4 entries are waiting for a second Treasurer to approve.')).toBeVisible();
  await pat.getByTestId('entry').filter({ hasText: 'Ann Banda' }).getByRole('button', { name: '✓ Approve' }).click();
  await expect(pat.getByTestId('entry').filter({ hasText: 'Ann Banda' }).getByText('✓ Approved')).toBeVisible();
  await pat.getByTestId('entry').filter({ hasText: 'Visiting Friend' }).getByRole('button', { name: 'Void…' }).click();
  const v = pat.getByRole('dialog', { name: /^Void R/ });
  await v.getByRole('textbox').fill('Entered twice');
  await press(v.getByRole('button', { name: 'Void it' }));
  await expect(pat.getByText('Voided: Entered twice')).toBeVisible();
  await expect(pat.getByTestId('income')).toHaveText('K 1,900.50');

  // Giving for the year: the family once, the member on her own.
  await pat.getByRole('button', { name: 'Giving by family / person' }).click();
  await expect(pat.getByRole('row', { name: /Banda family/ })).toContainText('K 500.00');
  await expect(pat.getByRole('row', { name: /Ann Banda/ })).toContainText('K 150.00');
  await expect(pat.getByRole('row', { name: /Visiting Friend/ })).toHaveCount(0);

  // Tina sees the reviews.
  await expect(page.getByTestId('income')).toHaveText('K 1,900.50');
  const stored = await readAll('contributions');
  expect(stored.map((d) => d.data.status).sort()).toEqual(['approved', 'pending', 'pending', 'rejected']);
  await pat.getByRole('button', { name: 'Giving by family / person' }).click();
  await ctx.close();
});

test('a pledge, and a receipt towards it once a second Treasurer approves it', async ({ page, browser }, info) => {
  await signIn(page, 'tina@example.com');
  await openTab(page, 'Finance');
  await view(page, 'Pledges');
  await page.getByRole('button', { name: '+ Pledge' }).click();
  const dlg = page.getByRole('dialog', { name: 'New pledge' });
  await dlg.getByLabel('Who promised it (a member, or a name)').fill('Bwalya Mulenga');
  await dlg.getByLabel('Amount promised (K)').fill('500');
  await dlg.getByRole('button', { name: 'Save pledge' }).click();
  const pledge = page.getByTestId('pledge').filter({ hasText: 'Bwalya Mulenga' });
  await expect(pledge).toContainText('Promised K 500.00');

  await view(page, 'Receipts');
  await page.getByRole('button', { name: '+ Receipt' }).click();
  const r = page.getByRole('dialog', { name: 'New receipt' });
  await r.getByLabel("Giver (a member, or type a visitor's name)").fill('Bwalya Mulenga');
  await r.getByLabel('Amount (K)').fill('200');
  await r.getByTestId('receipt-pledge').selectOption({ index: 1 });
  await r.getByRole('button', { name: 'Save receipt' }).click();
  await expect(r.getByRole('status')).toContainText('saved');
  await r.getByRole('button', { name: 'Done' }).click();

  const ctx = await browser.newContext({ baseURL: info.project.use.baseURL });
  const pat = await ctx.newPage();
  await signIn(pat, 'pat@example.com');
  await openTab(pat, 'Finance');
  await view(pat, 'Receipts');
  await pat
    .getByTestId('entry')
    .filter({ hasText: 'Bwalya Mulenga' })
    .getByRole('button', { name: '✓ Approve' })
    .click();
  await view(pat, 'Pledges');
  await expect(pat.getByTestId('pledge').filter({ hasText: 'Bwalya Mulenga' })).toContainText(
    'K 200.00 of K 500.00 received',
  );
  await view(pat, 'Overview');
  await expect(pat.getByTestId('tile-promised')).toContainText('K 300.00', { timeout: 20_000 });
  await ctx.close();
});

test('ushers do not see Finance', async ({ page }) => {
  await signIn(page, 'uma@example.com');
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Finance' })).toHaveCount(0);
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'More' }).click();
  await expect(page.getByRole('button', { name: 'Finance' })).toHaveCount(0);
});
