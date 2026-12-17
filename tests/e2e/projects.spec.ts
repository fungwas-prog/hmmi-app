import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { grant, makeAdmin, openTab, readAll, seedPeople } from './helpers';

import { PLANNER_ON } from '../../shared/roles';

// The Planner is switched off while it is redesigned (shared/roles.ts, PLANNER_ON).
test.skip(!PLANNER_ON, 'The Planner is switched off');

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

// The plan's other parts are under ⋯ More (Budget, Team, Send reminders, Programme sheet, Details).
const more = async (page: Page, item: string | RegExp) => {
  await page.getByRole('button', { name: '⋯ More' }).click();
  await page.getByRole('dialog').getByRole('button', { name: item }).click();
};
// Back from the budget to the tasks.
const tasksView = async (page: Page) => {
  if (await page.getByRole('button', { name: '‹ Tasks' }).count())
    await page.getByRole('button', { name: '‹ Tasks' }).click();
};

async function openProject(page: Page, title: string) {
  await openTab(page, 'Planner');
  await page.getByRole('button', { name: 'Projects' }).click();
  await page.getByText(title).first().click();
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  await more(page, 'Budget');
}

test('a gift for a new project; a second Treasurer confirms it; the lead asks within the approved line', async ({
  browser,
}, info) => {
  test.setTimeout(240_000);
  const base = info.project.use.baseURL;

  // The Treasurer records a gift and starts the project, with Lee as its lead.
  const tess = await as(browser, base, 'tess@example.com');
  await openTab(tess, 'Finance');
  await tess.getByRole('button', { name: '+ Receipt' }).click();
  const dlg = tess.getByRole('dialog', { name: 'New receipt' });
  await dlg.getByLabel("Giver (a member, or type a visitor's name)").fill('Gina Giver');
  await dlg.getByLabel('Category').selectOption('Building Fund');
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

  // Lee sees it waiting, gift by gift (no name).
  const lee = await as(browser, base, 'lee@example.com');
  await openProject(lee, 'Church roof');
  await expect(lee.getByTestId('funding')).toContainText('Waiting');
  await expect(lee.getByTestId('confirmed')).toHaveText('K 0.00');
  await lee.getByText(/Gifts received/).click();
  await expect(lee.getByTestId('gift')).toHaveCount(1);
  await expect(lee.getByTestId('gift')).not.toContainText('Gina');

  // A second Treasurer (Pam, an Admin) approves it: the project shows it confirmed.
  const pam = await as(browser, base, 'pam@example.com');
  await openTab(pam, 'Finance');
  await pam.getByTestId('entry').filter({ hasText: 'Gina Giver' }).getByRole('button', { name: '✓ Approve' }).click();
  await expect(lee.getByTestId('confirmed')).toHaveText('K 800.00', { timeout: 30_000 });
  await expect(lee.getByTestId('gift')).toContainText('Confirmed');

  // Lee adds the item to buy, with its price (the price is the quote); the Elders approve it.
  await tasksView(lee);
  await lee.getByRole('button', { name: '+ New card' }).click();
  const line = lee.getByRole('dialog');
  await line.getByLabel('Task', { exact: true }).fill('Iron sheets');
  await line.getByLabel('Budget (K)').fill('600');
  await press(line.getByRole('button', { name: 'Save' }));
  await openProject(pam, 'Church roof');
  await pam
    .getByTestId('budget-group')
    .filter({ hasText: 'Iron sheets' })
    .getByRole('button', { name: /Iron sheets/ })
    .last()
    .click();
  await press(pam.getByTestId('node-card').getByRole('button', { name: '✓ Approve K 600.00' }));
  await expect(pam.getByTestId('node-card').getByRole('status')).toHaveText('Approved.');

  // Lee asks the Treasury from the item: no more than its price; what was asked shows next time.
  await more(lee, 'Budget');
  const openSheets = async () => {
    await lee
      .getByTestId('budget-group')
      .getByRole('button', { name: /Iron sheets/ })
      .last()
      .click();
    return lee.getByTestId('node-card');
  };
  let item = await openSheets();
  await expect(item).toContainText('Approved', { timeout: 30_000 });
  await press(item.getByRole('button', { name: 'Ask the Treasury' }));
  let ask = lee.getByRole('dialog', { name: 'Ask the Treasury: Iron sheets' });
  await expect(ask.getByTestId('already')).toContainText('K 0.00');
  await expect(ask.getByLabel('Amount (K)')).toHaveValue('600');
  await ask.getByLabel('Amount (K)').fill('700');
  await expect(ask.getByRole('alert')).toContainText('More than the approved line');
  await expect(ask.getByRole('button', { name: 'Send to the Treasury' })).toBeDisabled();
  await ask.getByLabel('Amount (K)').fill('400');
  await press(ask.getByRole('button', { name: 'Send to the Treasury' }));
  item = await openSheets();
  await expect(item.getByTestId('item-request')).toContainText('Asked of the Treasury K 400.00', { timeout: 30_000 });

  await press(item.getByRole('button', { name: 'Ask the Treasury' }));
  ask = lee.getByRole('dialog', { name: 'Ask the Treasury: Iron sheets' });
  await expect(ask.getByTestId('already')).toContainText('K 400.00');
  await expect(ask.getByLabel('Amount (K)')).toHaveValue('200');
  await ask.getByLabel('Amount (K)').fill('300');
  await expect(ask.getByRole('alert')).toContainText('goes past the approved line');
  await expect(ask.getByRole('button', { name: 'Send to the Treasury' })).toBeDisabled();
  await press(ask.getByRole('button', { name: 'Cancel' }));

  // Lee (an ordinary member) follows the request under Expenses, but asks there only through a plan.
  await openTab(lee, 'Expenses');
  await expect(lee.getByTestId('request').filter({ hasText: 'Church roof: Iron sheets' })).toBeVisible();
  await expect(lee.getByRole('button', { name: '+ New request' })).toHaveCount(0);

  // The Treasurer sees the request against the line.
  await openTab(tess, 'Expenses');
  const card = tess.getByTestId('request').filter({ hasText: 'Church roof: Iron sheets' });
  await expect(card.getByTestId('against-line')).toContainText('Approved budget line: K 600.00');
  await expect(card.getByTestId('against-line')).toContainText('Already requested against this line: K 0.00');
  await expect(card.getByTestId('against-line')).toContainText('Project gifts confirmed: K 800.00');

  // The Treasurer recommends it; Lee (an ordinary member) hears of it on Home.
  await card.getByRole('button', { name: /Church roof: Iron sheets/ }).click();
  await card.getByRole('button', { name: 'Recommend' }).click();
  await expect(card).toContainText('✓ Recommended by Tess Treasurer');
  await openTab(lee, 'Home');
  await expect(lee.getByText('Church roof: Iron sheets: awaiting elder')).toBeVisible({ timeout: 20_000 });
  const reqs = (await readAll('expenseRequests')).filter((r) => r.data.planId === plan.id);
  expect(reqs.map((r) => [r.data.amount, r.data.lineAmount, r.data.requestedBy !== undefined])).toEqual([
    [400, 600, true],
  ]);

  // The Treasurer can also start a project from the Planner: the project only, opening on its budget.
  await openTab(tess, 'Planner');
  await tess.getByRole('button', { name: '+ New project' }).click();
  const np = tess.getByRole('dialog', { name: 'New project' });
  await expect(np.getByLabel('Start from')).toHaveCount(0);
  await np.getByLabel('Project', { exact: true }).fill('Borehole');
  await np.getByLabel('Target date').fill('2027-09-30');
  await np.getByRole('button', { name: 'Start planning' }).click();
  await expect(tess.getByRole('heading', { name: 'Borehole' })).toBeVisible();
  await expect(tess.getByTestId('wbs-budget-lens')).toBeVisible();
  const bore = async () => (await readAll('plans')).find((p) => p.data.title === 'Borehole');
  await expect.poll(bore).toBeTruthy();
  const b = (await bore())!;
  expect(b.data.kind).toBe('project');
  expect((await readAll(`plans/${b.id}/tasks`)).length + (await readAll(`plans/${b.id}/budget`)).length).toBe(0);
  // Nothing was refused: the phone has no changes waiting or needing attention.
  await expect(tess.getByRole('button', { name: 'Changes on this phone' }).getByRole('img')).toHaveAccessibleName(
    'Up to date',
    { timeout: 15_000 },
  );
});
