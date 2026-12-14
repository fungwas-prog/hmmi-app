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
  test.setTimeout(180_000);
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

  // Move the countdown up, and add Holy Communion led by Una and the Elders.
  await pat.getByRole('button', { name: 'Move Countdown up' }).click();
  await expect(pat.getByTestId('programme-item').nth(5)).toContainText('Countdown');
  await pat.getByRole('button', { name: '+ Programme item' }).click();
  const item = pat.getByRole('dialog', { name: 'New programme item' });
  await item.getByLabel('Item').fill('Holy Communion');
  const picker = item.getByRole('group', { name: 'Who leads it' });
  await picker.getByRole('searchbox').fill('una');
  await picker.getByRole('button', { name: '+ Una Usher' }).click();
  await picker.getByRole('searchbox').fill('The Elders');
  await picker.getByRole('button', { name: '+ “The Elders” (not in the app)' }).click();
  await item.getByRole('button', { name: 'Save' }).click();
  await expect(pat.getByTestId('programme-item').last()).toContainText('Holy Communion · Una Usher, The Elders');

  // Una is given the generator, and the fuel to buy.
  const gen = pat.getByTestId('task').filter({ hasText: 'Generator' });
  await gen.getByRole('button', { name: /^Edit Generator/ }).click();
  const tdlg = pat.getByRole('dialog', { name: 'Task' });
  await tdlg.getByRole('group', { name: 'Who does it' }).getByRole('searchbox').fill('una');
  await tdlg.getByRole('button', { name: '+ Una Usher' }).click();
  await tdlg.getByRole('button', { name: 'Save' }).click();
  await expect(gen).toContainText('Una Usher');
  const fuel = pat.getByTestId('budget-line').filter({ hasText: 'Fuel for the generator' });
  await fuel.getByRole('button', { name: 'Edit Fuel for the generator' }).click();
  const ldlg = pat.getByRole('dialog', { name: 'Budget line' });
  await ldlg.getByLabel('Estimate (K)').fill('600');
  await ldlg.getByRole('group', { name: 'Who buys it' }).getByRole('searchbox').fill('una');
  await ldlg.getByRole('button', { name: '+ Una Usher' }).click();
  await ldlg.getByRole('button', { name: 'Save' }).click();
  await expect(fuel).toContainText('Waiting for approval');
  await expect(fuel).toContainText('Buying: Una Usher');
  await fuel.getByRole('button', { name: '✓ Approve' }).click();
  await expect(fuel).toContainText('Approved · Pat Admin');

  // Publish the programme: a printable sheet with the church's name and logo, on Home for everyone.
  await pat.getByRole('button', { name: '📜 Programme sheet' }).click();
  const sheet = pat.getByTestId('programme-sheet');
  await expect(sheet.getByRole('img', { name: 'HMMI logo' })).toBeVisible();
  await expect(sheet).toContainText("Heavenly Messengers Ministries Int'l");
  await expect(sheet).toContainText('Holy Communion');
  await pat.getByLabel('Theme line (optional)').fill('Crossing over with God');
  await pat.getByRole('button', { name: '📢 Publish to everyone' }).click();
  await expect(pat.getByRole('status').filter({ hasText: 'Published' })).toBeVisible();
  await pat.getByRole('button', { name: '‹ Back' }).click();

  // Una sees her reminder, buys the fuel and records what it cost.
  const una = await as(browser, base, 'una@example.com');
  await openPlanner(una);
  await una.getByTestId('plan').filter({ hasText: 'Crossover Night Service' }).click();
  await una.getByRole('button', { name: '🔔 Send reminders' }).click();
  const rem = una.getByRole('dialog', { name: 'Send reminders' });
  await expect(rem.getByTestId('reminder').filter({ hasText: 'Una Usher' })).toContainText(
    '1 task · 1 in the programme · 1 to buy',
  );
  await rem.getByRole('button', { name: /Remind all 1 in the app/ }).click();
  await expect(rem.getByRole('status')).toContainText('of 1 people with something to do');
  await una.keyboard.press('Escape');
  const ufuel = una.getByTestId('budget-line').filter({ hasText: 'Fuel for the generator' });
  await ufuel.getByRole('button', { name: '💵 Ask Treasury' }).click();
  await ufuel.getByRole('button', { name: 'Tap again' }).click();
  await expect(ufuel).toContainText('Awaiting Treasurer');
  await ufuel.getByRole('button', { name: '🧾 Bought' }).click();
  await una
    .getByRole('dialog', { name: /Bought/ })
    .getByLabel('What it cost (K)')
    .fill('580');
  await una
    .getByRole('dialog', { name: /Bought/ })
    .getByRole('button', { name: 'Save' })
    .click();
  await expect(ufuel).toContainText('spent K 580.00');
  const [req] = (await readAll('expenseRequests')).filter((r) => String(r.data.purpose).startsWith('Crossover'));
  expect(req!.data).toMatchObject({ purpose: 'Crossover Night Service: Fuel for the generator', amount: 600 });

  // Everyone: the programme from Home's calendar.
  await una.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Home' }).click();
  await una.getByRole('button', { name: '📜 Programme' }).click();
  await expect(una.getByTestId('programme-sheet')).toContainText('Crossing over with God');
});
