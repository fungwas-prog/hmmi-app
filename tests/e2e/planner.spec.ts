import { expect, test, type Browser, type Page } from '@playwright/test';
import { grant, makeAdmin, readAll, seedPeople } from './helpers';

test.beforeAll(async () => {
  await seedPeople({ 'p-admin': 'Pat Admin', 'p-una': 'Una Usher' });
  await makeAdmin('pat@example.com', 'p-admin');
  await grant('pat@example.com', 'una@example.com', 'p-una', ['usher']);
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

async function openPlanner(page: Page) {
  const nav = page.getByRole('navigation', { name: 'Main' });
  if (await nav.getByRole('button', { name: 'Planner' }).count())
    return nav.getByRole('button', { name: 'Planner' }).click();
  await nav.getByRole('button', { name: 'More' }).click();
  await page.getByRole('button', { name: 'Planner' }).click();
}

test('Elders start a crossover plan; the team works through it', async ({ browser }, info) => {
  const base = info.project.use.baseURL;
  const pat = await as(browser, base, 'pat@example.com');
  await openPlanner(pat);
  await pat.getByRole('button', { name: '+ New plan' }).click();
  const dlg = pat.getByRole('dialog', { name: 'New plan' });
  await expect(dlg.getByLabel('Event')).toHaveValue('Crossover Night Service');
  await dlg.getByLabel('Where').fill('Main church');
  await dlg.getByRole('button', { name: 'Start planning' }).click();
  await expect(pat.getByRole('heading', { name: 'Crossover Night Service' })).toBeVisible();
  await expect(pat.getByTestId('programme-item')).toHaveCount(9);
  await expect(pat.getByTestId('task')).toHaveCount(8);

  // Move the countdown up, and add a choir item.
  await pat.getByRole('button', { name: 'Move Countdown up' }).click();
  await expect(pat.getByTestId('programme-item').nth(5)).toContainText('Countdown');
  await pat.getByRole('button', { name: '+ Programme item' }).click();
  const item = pat.getByRole('dialog', { name: 'New programme item' });
  await item.getByLabel('Item').fill('Holy Communion');
  await item.getByLabel('Who').fill('Elders');
  await item.getByRole('button', { name: 'Save' }).click();
  await expect(pat.getByTestId('programme-item').last()).toContainText('Holy Communion · Elders');
  await pat.getByRole('button', { name: '📅 Put on Home’s calendar' }).click();
  await expect(pat.getByRole('status')).toContainText('On Home’s calendar');

  // An usher on the team ticks off a task and asks the Treasury for fuel money.
  const una = await as(browser, base, 'una@example.com');
  await openPlanner(una);
  await una.getByTestId('plan').filter({ hasText: 'Crossover Night Service' }).click();
  const gen = una.getByTestId('task').filter({ hasText: 'Generator' });
  await gen.getByRole('checkbox').check();
  await expect(una.getByRole('heading', { name: 'Tasks (1/8)' })).toBeVisible();
  const fuel = una.getByTestId('budget-line').filter({ hasText: 'Fuel for the generator' });
  await fuel.getByRole('button', { name: 'Edit Fuel for the generator' }).click();
  await una.getByRole('dialog', { name: 'Budget line' }).getByLabel('Amount (K)').fill('600');
  await una.getByRole('dialog', { name: 'Budget line' }).getByRole('button', { name: 'Save' }).click();
  await expect(una.getByRole('heading', { name: 'Budget · K 600.00' })).toBeVisible();
  await fuel.getByRole('button', { name: '💵 Ask Treasury' }).click();
  await fuel.getByRole('button', { name: 'Tap again' }).click();
  await expect(fuel).toContainText('Awaiting Treasurer');
  const [req] = (await readAll('expenseRequests')).filter((r) => String(r.data.purpose).startsWith('Crossover'));
  expect(req!.data).toMatchObject({
    purpose: 'Crossover Night Service: Fuel for the generator',
    amount: 600,
    department: 'Planner',
  });
});
