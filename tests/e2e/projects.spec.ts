import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { grant, makeAdmin, openTab, readAll, seedPeople } from './helpers';

test.beforeAll(async () => {
  await seedPeople({
    'p-pj-admin': 'Pam Admin',
    'p-pj-tess': 'Tess Treasurer',
    'p-pj-lee': 'Lee Lead',
    'p-pj-giver': 'Gina Giver',
  });
  await makeAdmin('pam@example.com', 'p-pj-admin');
  await grant('pam@example.com', 'tess@example.com', 'p-pj-tess', ['treasurer']);
  await grant('pam@example.com', 'lee@example.com', 'p-pj-lee', ['member']);
});

const press = (button: Locator) => button.dispatchEvent('click');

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

test('a gift for a new project: the project knows the gift, never the giver; its lead plans it', async ({
  browser,
}, info) => {
  test.setTimeout(240_000);
  const base = info.project.use.baseURL;

  // The Treasurer records a gift and starts the project, with Lee as its lead.
  const tess = await as(browser, base, 'tess@example.com');
  await openTab(tess, 'Finance');
  await tess.getByRole('navigation', { name: 'Parts of Finance' }).getByRole('button', { name: 'Receipts' }).click();
  await tess.getByRole('button', { name: '+ Receipt' }).click();
  const dlg = tess.getByRole('dialog', { name: 'New receipt' });
  await dlg.getByLabel("Giver (a member, or type a visitor's name)").fill('Gina Giver');
  await dlg.getByLabel('Category').selectOption('Building Fund');
  await dlg.getByLabel('Service or programme').selectOption('Sabbath Service');
  await dlg.getByLabel('Amount (K)').fill('800');
  await dlg.getByLabel('For a project (optional)').selectOption({ label: '+ A new project…' });
  await dlg.getByLabel('Project name').fill('Church roof');
  await dlg.getByLabel('Target date').fill('2027-06-30');
  await dlg.getByLabel('Project lead (optional)').fill('Lee Lead');
  await press(dlg.getByRole('button', { name: 'Save receipt' }));
  await expect(dlg.getByRole('status')).toContainText('for Gina Giver saved · K 800.00');
  await expect(dlg.getByLabel('For a project (optional)')).toHaveValue(/.+/);
  await press(dlg.getByRole('button', { name: 'Done' }));
  await expect(tess.getByTestId('entry').filter({ hasText: 'Gina Giver' })).toContainText('for Church roof');

  // The project knows the gift, never the giver.
  const find = async () => (await readAll('plans')).find((p) => p.data.title === 'Church roof');
  await expect.poll(find).toBeTruthy();
  const plan = (await find())!;
  expect(plan.data.kind).toBe('project');
  expect(plan.data.memberIds).toEqual(['p-pj-lee']);
  await expect.poll(async () => (await readAll(`plans/${plan.id}/allocations`)).length).toBe(1);
  const [gift] = await readAll(`plans/${plan.id}/allocations`);
  expect(Object.keys(gift!.data).sort()).toEqual(['amount', 'date', 'fund', 'kind', 'status']);
  expect(gift!.data.status).toBe('pending');

  // A second Treasurer (Pam, an Admin) approves it.
  const pam = await as(browser, base, 'pam@example.com');
  await openTab(pam, 'Finance');
  await pam.getByRole('navigation', { name: 'Parts of Finance' }).getByRole('button', { name: 'Receipts' }).click();
  await pam.getByTestId('entry').filter({ hasText: 'Gina Giver' }).getByRole('button', { name: '✓ Approve' }).click();
  await expect
    .poll(async () => (await readAll(`plans/${plan.id}/allocations`))[0]?.data.status, { timeout: 30_000 })
    .toBe('confirmed');

  // Lee, its lead, finds the project in the Planner and adds to it.
  const lee = await as(browser, base, 'lee@example.com');
  await openTab(lee, 'Planner');
  const card = lee.getByTestId('plan-card').filter({ hasText: 'Church roof' });
  await expect(card).toContainText('Project');
  await card.getByRole('button', { name: /^\+ Add to / }).click();
  await lee.getByRole('textbox', { name: 'New card name' }).fill('Buy iron sheets');
  await lee.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(lee.getByTestId('card').filter({ hasText: 'Buy iron sheets' })).toContainText('No quantity');
  await expect
    .poll(async () => (await readAll(`plans/${plan.id}/tasks`)).map((t) => [t.data.title, t.data.type]))
    .toEqual([['Buy iron sheets', 'purchase']]);
});
