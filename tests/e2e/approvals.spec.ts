import { expect, test, type Browser, type Page } from '@playwright/test';
import { grant, makeAdmin, readAll, seedPeople, openTab } from './helpers';

test.beforeAll(async () => {
  await seedPeople({
    'p-admin': 'Pat Admin',
    'p-tina': 'Tina Treasurer',
    'p-dan': 'Dan Deacon',
    'p-eli': 'Eli Elder',
  });
  await makeAdmin('pat@example.com', 'p-admin');
  await grant('pat@example.com', 'tina@example.com', 'p-tina', ['treasurer']);
  await grant('pat@example.com', 'dan@example.com', 'p-dan', ['deacon']);
  await grant('pat@example.com', 'eli@example.com', 'p-eli', ['elder']);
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

async function openApprovals(page: Page) {
  const nav = page.getByRole('navigation', { name: 'Main' });
  if (await nav.getByRole('button', { name: 'Approvals' }).count())
    await nav.getByRole('button', { name: 'Approvals' }).click();
  else {
    await nav.getByRole('button', { name: 'More' }).click();
    await page.getByRole('button', { name: 'Approvals' }).click();
  }
  await expect(page.getByRole('heading', { name: 'Approvals', level: 2 })).toBeVisible();
}

async function raise(page: Page, what: string, amount: string, kind = 'Other') {
  await page.getByRole('button', { name: '+ Raise a request' }).click();
  const dlg = page.getByRole('dialog', { name: 'Raise a request' });
  await dlg.getByLabel('What the money is for').fill(what);
  await dlg.getByLabel('Amount (K)').fill(amount);
  await dlg.getByLabel('Kind of expense').selectOption(kind);
  await dlg.getByLabel('On behalf of (department or person)').fill('Deacons');
  return dlg;
}

const png = {
  name: 'quote.png',
  mimeType: 'image/png',
  buffer: Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
  ),
};

test('a deacon asks; two Elders approve once the money is in; the Treasurer pays in Finance', async ({
  browser,
}, info) => {
  const base = info.project.use.baseURL;

  // A deacon raises a request above K500: two Elders must approve it.
  const dan = await as(browser, base, 'dan@example.com');
  await openApprovals(dan);
  const dlg = await raise(dan, 'Paint for the hall', '650');
  await expect(dlg.getByTestId('route-preview')).toHaveText('Needs approval from 2 Elders.');
  await dlg.getByRole('button', { name: 'Raise request' }).click();
  await expect(dan.getByRole('status')).toContainText(/REQ-\d{4}-\w{5}: waiting for approval/);
  const req = dan.getByTestId('request').filter({ hasText: 'Paint for the hall' });
  await expect(req.getByTestId('request-line')).toHaveText('Needs 2 Elders: 0 of 2 so far.');
  await expect(req).toContainText('raised by Dan Deacon');
  // Dan adds a photo of the quotation; he cannot approve his own request.
  await req.getByRole('button', { name: /Paint for the hall/ }).click();
  await expect(req.getByRole('button', { name: 'Approve' })).toHaveCount(0);
  await expect.poll(async () => (await readAll('expenseRequests')).length).toBe(1);
  await req.getByRole('combobox', { name: 'What it is' }).selectOption('Invoice / quotation');
  await req.getByLabel('Photo or PDF').setInputFiles(png);
  await expect(req.getByTestId('attachment')).toContainText('Invoice / quotation', { timeout: 20_000 });

  // An Elder (here the Admin) sees it on Home, but no money is in yet: it cannot be approved.
  const pat = await as(browser, base, 'pat@example.com');
  await pat
    .getByTestId('waiting')
    .getByRole('button', { name: /1 request to approve/ })
    .click();
  await expect(pat.getByRole('heading', { name: 'Approvals', level: 2 })).toBeVisible();
  await expect(pat.getByTestId('free')).toContainText('K 0.00');
  const p = pat.getByTestId('request').filter({ hasText: 'Paint for the hall' });
  await expect(p.getByRole('note')).toContainText('It cannot go ahead yet');
  await p.getByRole('button', { name: /Paint for the hall/ }).click();
  await expect(p.getByRole('img', { name: 'Invoice / quotation' })).toBeVisible();
  await expect(p.getByRole('button', { name: 'Approve' })).toBeDisabled();

  // The Admin sets the cash the church held when the app started keeping the money.
  await pat.getByRole('button', { name: 'Approval rules…' }).click();
  const rules = pat.getByRole('dialog', { name: 'Approval rules' });
  await rules.getByLabel('Cash held when the app started keeping the money (K)').fill('1000');
  await rules.getByRole('button', { name: 'Save rules' }).click();
  await expect(pat.getByTestId('free')).toContainText('K 1,000.00', { timeout: 20_000 });

  await p.getByRole('button', { name: 'Approve' }).click();
  await expect(p.getByTestId('request-line')).toContainText('Needs 2 Elders: 1 of 2 so far. Approved by Pat Admin.');
  await expect(p.getByRole('button', { name: 'Approve' })).toHaveCount(0);

  // A second Elder approves: it is approved, waiting to be paid.
  const eli = await as(browser, base, 'eli@example.com');
  await openApprovals(eli);
  const e = eli.getByTestId('request').filter({ hasText: 'Paint for the hall' });
  await e.getByRole('button', { name: /Paint for the hall/ }).click();
  await e.getByRole('button', { name: 'Approve' }).click();
  await expect(eli.getByTestId('section-approved').getByTestId('request')).toContainText(
    'Approved by Pat Admin, Eli Elder.',
  );

  // The Treasurer pays it in Finance › Payments.
  const tina = await as(browser, base, 'tina@example.com');
  await expect(tina.getByTestId('waiting')).toContainText('1 approved request to pay out');
  await openTab(tina, 'Finance');
  await tina
    .getByRole('navigation', { name: 'Parts of Finance' })
    .getByRole('button', { name: /^Payments/ })
    .click();
  const t = tina.getByTestId('to-pay').filter({ hasText: 'Paint for the hall' });
  await expect(t).toContainText('approved by Pat Admin, Eli Elder');
  await t.getByRole('button', { name: 'Pay K 650.00' }).click();
  await t.getByLabel('Reference').fill('MM-777');
  await t.getByRole('button', { name: 'Paid K 650.00' }).click();
  await expect(tina.getByTestId('paid').filter({ hasText: 'Paint for the hall' })).toBeVisible();
  await tina.getByRole('navigation', { name: 'Parts of Finance' }).getByRole('button', { name: 'Overview' }).click();
  await expect(tina.getByTestId('tile-paid-out')).toContainText('K 650.00', { timeout: 20_000 });
  await expect(tina.getByTestId('tile-cash')).toContainText('K 350.00');

  // Dan, who asked, adds a photo of what he bought, and Home has the news.
  await openApprovals(dan);
  const paid = dan.getByTestId('section-paid');
  await paid.locator('summary').click();
  const pr = paid.getByTestId('request').filter({ hasText: 'Paint for the hall' });
  await expect(pr.getByTestId('request-line')).toContainText('Paid on');
  await pr.getByRole('button', { name: /Paint for the hall/ }).click();
  await expect(pr).toContainText('Bought it? Add the receipt and a photo');
  await pr.getByRole('combobox', { name: 'What it is' }).selectOption('Photo of what was bought');
  await pr.getByLabel('Photo or PDF').setInputFiles({ ...png, name: 'paint.png' });
  await expect(pr.getByTestId('attachment').filter({ hasText: 'Photo of what was bought' })).toBeVisible();
  await dan.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Home' }).click();
  await expect(dan.getByTestId('waiting')).toContainText('Your request — Paint for the hall: paid');

  // A routine expense goes straight to the Treasury; a large one can be declined, with a reason.
  await openApprovals(dan);
  const fuel = await raise(dan, 'Fuel for the genset', '200', 'Fuel');
  await expect(fuel.getByTestId('route-preview')).toContainText('Goes straight to the Treasury');
  await fuel.getByRole('button', { name: 'Raise request' }).click();
  await expect(dan.getByRole('status')).toContainText('sent to the Treasury');
  // (The server decides the route: allow it its round trip.)
  await expect(dan.getByTestId('section-approved')).toContainText('Fuel for the genset', { timeout: 20_000 });
  const chairs = await raise(dan, 'New chairs', '900');
  await chairs.getByRole('button', { name: 'Raise request' }).click();
  await expect(dan.getByTestId('section-submitted')).toContainText('New chairs');

  await openApprovals(eli);
  const c = eli.getByTestId('request').filter({ hasText: 'New chairs' });
  await c.getByRole('button', { name: /New chairs/ }).click();
  await c.getByRole('button', { name: 'Decline' }).click();
  await c.getByLabel(/Why/).fill('Not this month');
  await c.getByRole('button', { name: 'Decline request' }).click();
  await eli.getByTestId('section-rejected').locator('summary').click();
  await expect(eli.getByTestId('section-rejected')).toContainText('Declined by Eli Elder: “Not this month”');

  const stored = (await readAll('expenseRequests')).map((r) => r.data);
  expect(stored.find((r) => r.purpose === 'Paint for the hall')).toMatchObject({
    status: 'paid',
    route: 'elders',
    need: 2,
    approverNames: ['Pat Admin', 'Eli Elder'],
    paidRef: 'MM-777',
    requesterName: 'Dan Deacon',
  });
  expect(stored.find((r) => r.purpose === 'Fuel for the genset')).toMatchObject({
    status: 'approved',
    route: 'direct',
    category: 'Fuel',
  });
  expect(stored.find((r) => r.purpose === 'New chairs')).toMatchObject({
    status: 'rejected',
    declineNote: 'Not this month',
  });
});
