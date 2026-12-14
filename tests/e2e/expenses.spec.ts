import { expect, test, type Browser, type Page } from '@playwright/test';
import { grant, makeAdmin, readAll, seedPeople } from './helpers';

test.beforeAll(async () => {
  await seedPeople({ 'p-admin': 'Pat Admin', 'p-tina': 'Tina Treasurer', 'p-dan': 'Dan Deacon' });
  await makeAdmin('pat@example.com', 'p-admin');
  await grant('pat@example.com', 'tina@example.com', 'p-tina', ['treasurer']);
  await grant('pat@example.com', 'dan@example.com', 'p-dan', ['deacon']);
});

async function as(browser: Browser, baseURL: string | undefined, email: string): Promise<Page> {
  const page = await (await browser.newContext({ baseURL })).newPage();
  await page.goto('/');
  await page.waitForFunction(() => '__hmmiTestSignIn' in window);
  await page.evaluate(
    (e) => (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn(e),
    email,
  );
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  return page;
}

async function openExpenses(page: Page) {
  const nav = page.getByRole('navigation', { name: 'Main' });
  if (await nav.getByRole('button', { name: 'Expenses' }).count())
    await nav.getByRole('button', { name: 'Expenses' }).click();
  else {
    await nav.getByRole('button', { name: 'More' }).click();
    await page.getByRole('button', { name: 'Expenses' }).click();
  }
  await expect(page.getByRole('button', { name: '+ New request' })).toBeVisible();
}

test('a deacon asks; the Treasurer recommends; an Elder approves; the Treasurer pays; Finance shows it', async ({
  browser,
}, info) => {
  const base = info.project.use.baseURL;

  // A deacon asks for money (Expenses is under More for a deacon).
  const dan = await as(browser, base, 'dan@example.com');
  await openExpenses(dan);
  await dan.getByRole('button', { name: '+ New request' }).click();
  const dlg = dan.getByRole('dialog', { name: 'New expense request' });
  await dlg.getByLabel('Purpose').fill('Paint for the hall');
  await dlg.getByLabel('Amount (K)').fill('450');
  await dlg.getByLabel('Department').fill('Deacons');
  await dlg.getByLabel('Amount (K)').press('Enter');
  await expect(dan.getByRole('status')).toContainText(/Submitted REQ-\d{4}-\w{5}/);
  const req = dan.getByTestId('request').filter({ hasText: 'Paint for the hall' });
  await expect(req).toContainText('Awaiting Treasurer');
  await expect(req).toContainText('by Dan Deacon');
  await req.getByRole('button', { name: /Paint for the hall/ }).click();
  await expect(req).toContainText('You cannot review your own request.');
  // Dan adds a photo of the quotation; the Treasurer sees it.
  await req.getByRole('combobox', { name: 'What it is' }).selectOption('Invoice / quotation');
  await req.getByLabel('Photo or PDF').setInputFiles({
    name: 'quote.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64',
    ),
  });
  await expect(req.getByTestId('attachment')).toContainText('Invoice / quotation');
  await expect.poll(async () => (await readAll('expenseRequests')).length).toBe(1);

  // The Treasurer recommends it.
  const tina = await as(browser, base, 'tina@example.com');
  // Home tells the Treasurer it is waiting for her, and takes her there.
  await tina
    .getByTestId('waiting')
    .getByRole('button', { name: /1 expense request to recommend/ })
    .click();
  await expect(tina.getByRole('button', { name: '+ New request' })).toBeVisible();
  const t = tina.getByTestId('request').filter({ hasText: 'Paint for the hall' });
  await t.getByRole('button', { name: /Paint for the hall/ }).click();
  await expect(t.getByRole('img', { name: 'Invoice / quotation' })).toBeVisible();
  await t.getByRole('button', { name: 'Recommend' }).click();
  await expect(t).toContainText('Awaiting Elder');
  await expect(t).toContainText('✓ Recommended by Tina Treasurer');

  // An Elder (here the Admin) approves.
  const pat = await as(browser, base, 'pat@example.com');
  await expect(pat.getByTestId('waiting')).toContainText('1 expense request to approve');
  await openExpenses(pat);
  const p = pat.getByTestId('request').filter({ hasText: 'Paint for the hall' });
  await p.getByRole('button', { name: /Paint for the hall/ }).click();
  await p.getByRole('button', { name: 'Reject' }).click();
  await expect(p.getByRole('alert')).toHaveText('Say why it is rejected');
  await p.getByRole('button', { name: 'Approve' }).click();
  await expect(p).toContainText('Approved · to pay');

  // The Treasurer pays it, and the week's Finance page counts it.
  await t.getByRole('button', { name: /Paint for the hall/ }).click();
  await t.getByLabel('Reference').fill('MM-777');
  await t.getByRole('button', { name: 'Mark as paid' }).click();
  // Paid requests leave the Open list, as in Version 55.
  await tina.getByRole('tab', { name: 'Paid (1)' }).click();
  await expect(t).toContainText('💵 Paid by Tina Treasurer');
  await tina.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Finance' }).click();
  await expect(tina.getByTestId('spent')).toHaveText('K 450.00');
  await expect(tina.getByTestId('net')).toHaveText('K -450.00');
  await expect(tina.getByText('Expenses paid this week (1)')).toBeVisible();

  // Dan, who asked, adds a photo of what he bought.
  await openExpenses(dan);
  await dan.getByRole('tab', { name: 'Paid (1)' }).click();
  const paid = dan.getByTestId('request').filter({ hasText: 'Paint for the hall' });
  await paid.getByRole('button', { name: /Paint for the hall/ }).click();
  await expect(paid).toContainText('Bought it? Add the receipt and a photo');
  await paid.getByRole('combobox', { name: 'What it is' }).selectOption('Photo of what was bought');
  await paid.getByLabel('Photo or PDF').setInputFiles({
    name: 'paint.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64',
    ),
  });
  await expect(paid.getByTestId('attachment').filter({ hasText: 'Photo of what was bought' })).toBeVisible();

  // Dan's Home has the news.
  await dan.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Home' }).click();
  await expect(dan.getByTestId('waiting')).toContainText('Your request — Paint for the hall: paid');
  await dan.getByRole('button', { name: 'Mark news as read' }).click();
  await expect(dan.getByTestId('waiting')).toHaveCount(0);

  const [stored] = await readAll('expenseRequests');
  expect(stored!.data).toMatchObject({
    status: 'paid',
    paidMethod: 'Cash',
    paidRef: 'MM-777',
    requesterName: 'Dan Deacon',
  });
});
