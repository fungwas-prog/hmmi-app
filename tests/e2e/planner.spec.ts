import { expect, test, type Browser, type Page } from '@playwright/test';
import { grant, makeAdmin, readAll, seedPeople } from './helpers';
import { churchDate } from '../../shared/attendance';

test.beforeAll(async () => {
  await seedPeople({ 'p-admin': 'Pat Admin', 'p-una': 'Una Usher', 'p-sam': 'Sam Sparky', 'p-zed': 'Zed Member' });
  await makeAdmin('pat@example.com', 'p-admin');
  await grant('pat@example.com', 'una@example.com', 'p-una', ['usher']);
  await grant('pat@example.com', 'sam@example.com', 'p-sam', ['member']);
  await grant('pat@example.com', 'zed@example.com', 'p-zed', ['member']);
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
async function pick(scope: ReturnType<Page['getByRole']>, group: string, name: string) {
  await scope.getByRole('group', { name: group }).getByRole('searchbox').fill(name.slice(0, 4));
  await scope.getByRole('button', { name: `+ ${name}` }).click();
}

// The plan's cards: a tile opens to its panels (Expand all shows them all); an item's row
// opens its details card; ‹ All cards goes back.
const row = (page: Page, title: string) => page.getByTestId('task').filter({ hasText: title }).first();
const tile = (page: Page, title: string) => page.getByTestId('tile').filter({ hasText: title }).first();
const openTile = async (page: Page, title: string) => {
  await tile(page, title).click();
  await expect(page.getByTestId('focus')).toBeVisible();
  await page.getByRole('button', { name: 'Expand all' }).click();
};
const home = async (page: Page) => {
  for (let i = 0; i < 2 && (await page.getByTestId('focus').count()); i++)
    await page.getByRole('button', { name: /^‹ (All cards|Back to)/ }).click();
  await expect(page.getByTestId('focus')).toHaveCount(0);
};
const openCard = async (page: Page, title: string) => {
  await row(page, title).locator('.tr-main').click();
  return page.getByTestId('node-card');
};
// An item's details card has Edit details, which opens the task form.
const editTask = async (page: Page, title: string) => {
  const card = await openCard(page, title);
  await card.getByRole('button', { name: 'Edit details' }).click();
  return page.getByRole('dialog').filter({ has: page.getByRole('button', { name: 'Save' }) });
};
// A tile's own details (its Summary panel's Details).
const tileDetails = async (page: Page, title: string) => {
  await openTile(page, title);
  await page.getByTestId('panel').filter({ hasText: 'Summary' }).getByRole('button', { name: 'Details' }).click();
  return page.getByTestId('node-card');
};

test('a plan’s team works on it by role; the church sees what is open to it', async ({ browser }, info) => {
  test.setTimeout(180_000);
  const base = info.project.use.baseURL;

  // An Elder starts the crossover plan with Una as Project lead.
  const pat = await as(browser, base, 'pat@example.com');
  await openPlanner(pat);
  await pat.getByRole('button', { name: '+ New plan' }).click();
  const dlg = pat.getByRole('dialog', { name: 'New plan' });
  await expect(dlg.getByLabel('Event')).toHaveValue('Crossover Night Service');
  await dlg.getByLabel('Where').fill('Main church');
  await pick(dlg, 'Project lead (can add the rest of the team)', 'Una Usher');
  await dlg.getByRole('button', { name: 'Start planning' }).click();
  await expect(pat.getByRole('heading', { name: 'Crossover Night Service' })).toBeVisible();
  // Tiles: the Programme with its 9 items, the 4 things to buy or hire, and the 8 other tasks.
  await expect(pat.getByTestId('tile')).toHaveCount(3);
  await expect(tile(pat, 'Programme')).toContainText('0/9');
  await expect(tile(pat, 'Other tasks')).toContainText('0/8');
  await expect(pat.getByRole('tab')).toHaveText(['Tasks', 'Budget']);
  await expect(pat.getByTestId('run-sheet')).toHaveText('0 of 9 confirmed ready · 0 done');

  // The programme is a task like any other: an item added under it, led by Una and the Elders.
  await openTile(pat, 'Programme');
  await pat.getByRole('button', { name: 'Add an item under Programme', exact: true }).click();
  const item = pat.getByRole('dialog');
  await item.getByLabel('Item', { exact: true }).fill('Holy Communion');
  await pick(item, 'Resources (who)', 'Una Usher');
  await item.getByRole('group', { name: 'Resources (who)' }).getByRole('searchbox').fill('The Elders');
  await item.getByRole('button', { name: '+ “The Elders” (not in the app)' }).click();
  await item.getByRole('button', { name: 'Save' }).click();
  await expect(row(pat, 'Holy Communion')).toContainText('Una Usher, The Elders');
  await expect(pat.getByTestId('focus')).toContainText('0/10 done');
  await home(pat);
  await expect(pat.getByTestId('run-sheet')).toHaveText('0 of 10 confirmed ready · 0 done');

  // Sam gets the generator, and the fuel to buy; its price is the quote, and the Elder approves it.
  await openTile(pat, 'Other tasks');
  let form = await editTask(pat, 'Generator');
  await pick(form, 'Resources (who)', 'Sam Sparky');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(row(pat, 'Generator')).toContainText('Sam Sparky');
  await home(pat);
  await openTile(pat, 'Things to buy or hire');
  form = await editTask(pat, 'Fuel for the generator');
  await pick(form, 'Resources (who)', 'Sam Sparky');
  await form.getByLabel('Budget (K)').fill('600');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(row(pat, 'Fuel for the generator')).toContainText('K 600.00 · Waiting for approval');
  let card = await openCard(pat, 'Fuel for the generator');
  await card.getByRole('button', { name: '✓ Approve K 600.00' }).click();
  await expect(card.getByRole('status')).toHaveText('Approved.');
  await card.getByRole('button', { name: 'Close' }).click();
  await home(pat);
  await expect(tile(pat, 'Things to buy or hire')).toContainText('K 600.00');
  // The budget gathers the priced items from the tasks; there is no separate list to keep.
  await pat.getByRole('tab', { name: 'Budget' }).click();
  await expect(pat.getByRole('button', { name: '+ Budget line' })).toHaveCount(0);
  const buy = pat.getByTestId('budget-group').filter({ hasText: 'Things to buy or hire' });
  await expect(buy).toContainText('Fuel for the generator');
  await expect(buy).toContainText('K 600.00');
  await expect(buy).toContainText('Approved');

  // Publish the programme sheet (logo, church name) to Home's calendar.
  await pat.getByRole('button', { name: 'Programme sheet' }).click();
  const sheet = pat.getByTestId('programme-sheet');
  await expect(sheet.getByRole('img', { name: 'HMMI logo' })).toBeVisible();
  await expect(sheet).toContainText("Heavenly Messengers Ministries Int'l");
  await expect(sheet).toContainText('Holy Communion');
  await pat.getByLabel('Theme line (optional)').fill('Crossing over with God');
  await pat.getByRole('button', { name: 'Publish to everyone' }).click();
  await expect(pat.getByRole('status').filter({ hasText: 'Published' })).toBeVisible();

  // Una, the lead: adds Sam as Electrician and opens the plan to the church (budget kept to the team).
  const una = await as(browser, base, 'una@example.com');
  await openPlanner(una);
  await una.getByTestId('plan').filter({ hasText: 'Crossover Night Service' }).click();
  await expect(una.getByText('You are on the team: Project lead')).toBeVisible();
  await una.getByRole('button', { name: /^Team/ }).click();
  const team = una.getByRole('dialog', { name: /Team/ });
  await pick(team, 'People', 'Sam Sparky');
  await team.getByLabel('Role', { exact: true }).selectOption('Electrician');
  await team.getByRole('button', { name: '+ Add 1' }).click();
  await team.getByLabel('The whole church').check();
  await team.getByRole('button', { name: 'Save team' }).click();
  await expect(team.getByRole('status')).toHaveText('Saved.');
  await expect(team.getByTestId('team-member')).toHaveCount(2);
  await una.keyboard.press('Escape');

  // Reminders: Sam has a task and something to buy.
  await una.getByRole('button', { name: 'Send reminders' }).click();
  const rem = una.getByRole('dialog', { name: 'Send reminders' });
  await expect(rem.getByTestId('reminder').filter({ hasText: 'Sam Sparky' })).toContainText('1 task · 1 to buy');
  await rem.getByRole('button', { name: /Remind all/ }).click();
  await expect(rem.getByRole('status')).toContainText('people with something to do');
  await una.keyboard.press('Escape');

  // Sam, the electrician: ticks off his task and records the fuel bought; nothing else to change.
  const sam = await as(browser, base, 'sam@example.com');
  await openPlanner(sam);
  await sam.getByTestId('plan').filter({ hasText: 'Crossover Night Service' }).click();
  await expect(sam.getByText('You are on the team: Electrician')).toBeVisible();
  await expect(sam.getByRole('button', { name: '+ New card' })).toHaveCount(0);
  await openTile(sam, 'Other tasks');
  await expect(row(sam, 'Decorations and lighting').getByRole('checkbox')).toBeDisabled();
  await row(sam, 'Generator').getByRole('checkbox').check();
  await expect(sam.getByRole('heading', { name: 'Tasks (1/22)' })).toBeVisible();
  await home(sam);
  await openTile(sam, 'Things to buy or hire');
  card = await openCard(sam, 'Fuel for the generator');
  await card.getByLabel('Actual cost spent (K)').fill('580');
  await card.getByRole('button', { name: /Mark bought/ }).click();
  await expect(card).toContainText('Bought · Spent K 580.00');
  await card.getByRole('button', { name: 'Quote and receipts' }).click();
  await card.getByRole('combobox', { name: 'What it is' }).selectOption('Photo of what was bought');
  await card.getByLabel('Photo or PDF').setInputFiles({
    name: 'fuel.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64',
    ),
  });
  await expect(card.getByTestId('attachment')).toContainText('Photo of what was bought');
  await card.getByRole('button', { name: 'Close' }).click();
  await sam.getByRole('tab', { name: 'Budget' }).click();
  await expect(sam.getByTestId('budget-group').filter({ hasText: 'Things to buy or hire' })).toContainText('Bought');
  await expect.poll(async () => (await readAll('plans')).length).toBe(1);

  // Zed, in the church but not on the team: the published programme, not the budget or the tasks.
  const zed = await as(browser, base, 'zed@example.com');
  await openPlanner(zed);
  await zed.getByTestId('plan').filter({ hasText: 'Crossover Night Service' }).click();
  await expect(zed.getByTestId('run-sheet')).toHaveCount(0);
  await expect(zed.getByText('For the team.')).toHaveCount(2);
  await zed.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Home' }).click();
  await zed.getByRole('button', { name: 'Programme' }).click();
  await expect(zed.getByTestId('programme-sheet')).toContainText('Crossing over with God');
  await expect(zed.getByTestId('programme-sheet')).toContainText('Holy Communion');
});

test('a funded project from its template; filters; a copy of a plan; removing works with no signal', async ({
  browser,
}, info) => {
  test.setTimeout(180_000);
  const pat = await as(browser, info.project.use.baseURL, 'pat@example.com');
  await openPlanner(pat);
  await pat.getByRole('button', { name: '+ New plan' }).click();
  let dlg = pat.getByRole('dialog', { name: 'New plan' });
  await dlg.getByLabel('Start from').selectOption({ label: 'Funded project' });
  await dlg.getByLabel('Project', { exact: true }).fill('Church roof');
  await dlg.getByLabel('Target date').fill('2027-06-30');
  await dlg.getByRole('combobox', { name: /^Fund\b/ }).selectOption('Building Fund');
  await dlg.getByRole('button', { name: 'Start planning' }).click();
  await expect(pat.getByRole('heading', { name: 'Church roof' })).toBeVisible();
  await expect(pat.getByText('Project · Building Fund')).toBeVisible();
  // A project opens on its budget: nothing priced yet.
  await expect(pat.getByTestId('wbs-budget-lens')).toContainText('No prices yet');
  await pat.getByRole('tab', { name: 'Tasks' }).click();
  // The 3 things to buy on a tile of their own, and its 4 tasks on another.
  await expect(pat.getByTestId('tile')).toHaveCount(2);
  await openTile(pat, 'Things to buy or hire');
  await expect(pat.getByTestId('task')).toHaveCount(3);

  // Removing an item with no signal: gone once the signal returns.
  await pat.context().setOffline(true);
  const transport = await openCard(pat, 'Transport and delivery');
  await transport.getByRole('button', { name: 'Remove Transport and delivery' }).click();
  await transport.getByRole('button', { name: 'Remove Transport and delivery' }).click();
  await expect(pat.getByTestId('task')).toHaveCount(2);
  await pat.context().setOffline(false);
  await expect
    .poll(
      async () => {
        // The plan may still be on its way from this phone's outbox.
        const plan = (await readAll('plans')).find((p) => p.data.title === 'Church roof');
        return plan ? (await readAll(`plans/${plan.id}/tasks`)).length : -1;
      },
      { timeout: 30_000 },
    )
    .toBe(7);

  // The list: projects and events apart.
  await pat.getByRole('button', { name: '‹ All plans' }).click();
  await pat.getByRole('button', { name: 'Projects' }).click();
  await expect(pat.getByTestId('plan')).toHaveText([/Church roof/]);
  await pat.getByRole('button', { name: 'Events' }).click();
  await expect(pat.getByTestId('plan').filter({ hasText: 'Church roof' })).toHaveCount(0);
  await pat.getByRole('button', { name: 'All', exact: true }).click();

  // A copy of the project: its tasks come along, in their tree.
  await pat.getByRole('button', { name: '+ New plan' }).click();
  dlg = pat.getByRole('dialog', { name: 'New plan' });
  await dlg.getByLabel('Start from').selectOption({ label: 'Church roof (2027)' });
  await expect(dlg.getByLabel('Project', { exact: true })).toHaveValue('Church roof');
  await dlg.getByLabel('Project', { exact: true }).fill('Church roof, phase 2');
  await dlg.getByLabel('Target date').fill('2027-12-31');
  await dlg.getByRole('button', { name: 'Start planning' }).click();
  await expect(pat.getByRole('heading', { name: 'Church roof, phase 2' })).toBeVisible();
  await pat.getByRole('tab', { name: 'Tasks' }).click();
  await expect(pat.getByTestId('tile')).toHaveCount(2);
  await openTile(pat, 'Things to buy or hire');
  await expect(pat.getByTestId('task')).toHaveCount(2);
});

test('the overnight programme: moderators confirm who is ready, then tick it off as it runs', async ({
  browser,
}, info) => {
  test.setTimeout(180_000);
  const base = info.project.use.baseURL;
  const today = churchDate(Date.now());

  // An Elder starts it from the template, with Una as Project lead.
  const pat = await as(browser, base, 'pat@example.com');
  await openPlanner(pat);
  await pat.getByRole('button', { name: '+ New plan' }).click();
  const dlg = pat.getByRole('dialog', { name: 'New plan' });
  await dlg.getByLabel('Start from').selectOption({ label: 'Overnight prayer' });
  await expect(dlg.getByLabel('Event')).toHaveValue('Overnight Prayer Programme');
  await dlg.getByLabel('Date').fill(today);
  await pick(dlg, 'Project lead (can add the rest of the team)', 'Una Usher');
  await dlg.getByRole('button', { name: 'Start planning' }).click();
  await expect(pat.getByRole('heading', { name: 'Overnight Prayer Programme' })).toBeVisible();
  await expect(pat.getByTestId('run-sheet')).toHaveText('0 of 8 confirmed ready · 0 done');
  // Offered in Check-In on its night.
  await expect
    .poll(async () =>
      (await readAll('activities'))
        .filter((a) => a.data.planId)
        .map((a) => [a.data.name, a.data.date, a.data.startTime, a.data.endTime]),
    )
    .toContainEqual(['Overnight Prayer Programme', today, '19:00', '05:00']);

  // Una makes Sam a moderator, and Zed a budget contributor for the things to buy.
  const una = await as(browser, base, 'una@example.com');
  await openPlanner(una);
  await una.getByTestId('plan').filter({ hasText: 'Overnight Prayer Programme' }).click();
  await una.getByRole('button', { name: /^Team/ }).click();
  const team = una.getByRole('dialog', { name: /Team/ });
  await pick(team, 'People', 'Sam Sparky');
  await team.getByLabel('Role', { exact: true }).selectOption('Moderator');
  await team.getByRole('button', { name: '+ Add 1' }).click();
  await pick(team, 'People', 'Zed Member');
  await team.getByLabel('Role', { exact: true }).selectOption('Budget contributor');
  await team.getByRole('button', { name: '+ Add 1' }).click();
  await team.getByRole('button', { name: 'Save team' }).click();
  await expect(team.getByRole('status')).toHaveText('Saved.');
  await una.keyboard.press('Escape');
  const buyCard = await tileDetails(una, 'Things to buy or hire');
  await buyCard.getByRole('button', { name: 'Edit details' }).click();
  await pick(una.getByRole('dialog'), 'Resources (who)', 'Zed Member');
  await una.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await home(una);
  await expect(tile(una, 'Things to buy or hire')).toContainText('Zed Member');

  // Zed adds and prices an item of his own under it; the others are not his to change.
  const zed = await as(browser, base, 'zed@example.com');
  await openPlanner(zed);
  await zed.getByTestId('plan').filter({ hasText: 'Overnight Prayer Programme' }).click();
  await openTile(zed, 'Things to buy or hire');
  await zed.getByRole('button', { name: 'Add an item under Things to buy or hire' }).click();
  const zl = zed.getByRole('dialog');
  await zl.getByLabel('Item', { exact: true }).fill('Rope and bucket');
  await zl.getByLabel('Budget (K)').fill('150');
  await zl.getByRole('button', { name: 'Save' }).click();
  await expect(row(zed, 'Rope and bucket')).toContainText('Zed Member');
  await expect(row(zed, 'Rope and bucket')).toContainText('K 150.00 · Waiting for approval');
  const zcard = await openCard(zed, 'Rope and bucket');
  await expect(zcard).toContainText('Waiting for approval');
  await expect(zcard.getByRole('button', { name: /Approve/ })).toHaveCount(0);
  await expect(zcard.getByRole('button', { name: 'Edit details' })).toHaveCount(0);
  await zcard.getByRole('button', { name: 'Close' }).click();
  await home(zed);
  await expect(zed.getByRole('button', { name: 'Changes on this phone' }).getByRole('img')).toHaveAccessibleName(
    'Up to date',
    { timeout: 15_000 },
  );

  // Before the night: Sam follows up and marks who is ready.
  const sam = await as(browser, base, 'sam@example.com');
  await openPlanner(sam);
  await sam.getByTestId('plan').filter({ hasText: 'Overnight Prayer Programme' }).click();
  await expect(sam.getByText('You are on the team: Moderator')).toBeVisible();
  const sheet = sam.getByTestId('run-sheet');
  await expect(sheet).toHaveText('0 of 8 confirmed ready · 0 done');
  await openTile(sam, 'Programme');
  let icard = await openCard(sam, 'Intercession');
  await icard.getByRole('button', { name: 'Confirm ready' }).click();
  await expect(icard.getByRole('button', { name: '✓ Confirmed' })).toBeVisible();
  await icard.getByRole('button', { name: 'Close' }).click();
  await expect(row(sam, 'Intercession')).toContainText('✓ Ready');
  await home(sam);
  await expect(sheet).toHaveText('1 of 8 confirmed ready · 0 done');
  // Not his to tick outside the programme.
  await openTile(sam, 'Things to buy or hire');
  await expect(row(sam, 'Speakers ×2').getByRole('checkbox')).toBeDisabled();
  await home(sam);

  // On the night: ticked off as it happens (Up next), and a note on an item.
  const next = sam.getByTestId('up-next');
  await expect(next).toContainText('Start: opening prayer');
  await next.getByRole('button', { name: '✓ Done' }).click();
  await expect(next).toContainText('Intercession');
  await expect(sheet).toHaveText('2 of 8 confirmed ready · 1 done');
  await expect(sam.getByTestId('run-pacing')).toBeVisible();
  await openTile(sam, 'Programme');
  icard = await openCard(sam, 'Intercession');
  await icard.getByLabel('Team notes').fill('Martin stood in for Mike');
  await icard.getByRole('button', { name: 'Save notes' }).click();
  await expect(icard.getByRole('status')).toHaveText('Notes saved.');
  await icard.getByRole('button', { name: 'Close' }).click();

  // Una and Zed (both on the team) see the run sheet and the moderators' notes as it happens; it is saved.
  await openTile(una, 'Programme');
  await expect(row(una, 'Start: opening prayer').getByRole('checkbox')).toBeChecked();
  await expect(zed.getByTestId('run-sheet')).toHaveText('2 of 8 confirmed ready · 1 done');
  await openTile(zed, 'Programme');
  const zcard2 = await openCard(zed, 'Intercession');
  await expect(zcard2).toContainText('Martin stood in for Mike');
  await expect
    .poll(async () => {
      const plan = (await readAll('plans')).find((p) => p.data.title === 'Overnight Prayer Programme');
      if (!plan) return null;
      const items = await readAll(`plans/${plan.id}/tasks`);
      return items.filter((x) => x.data.done === true).map((x) => /^\d\d:\d\d$/.test(String(x.data.doneTime)));
    })
    .toEqual([true]);
});

test('a project can wait for its target date until its resources are known', async ({ browser }, info) => {
  const pat = await as(browser, info.project.use.baseURL, 'pat@example.com');
  await openPlanner(pat);
  await pat.getByRole('button', { name: '+ New plan' }).click();
  const dlg = pat.getByRole('dialog', { name: 'New plan' });
  await dlg.getByLabel('Start from').selectOption({ label: 'Funded project' });
  await dlg.getByLabel('Project', { exact: true }).fill('Church building painting');
  await dlg.getByRole('button', { name: 'Start planning' }).click();
  await expect(pat.getByRole('heading', { name: 'Church building painting' })).toBeVisible();
  await expect(pat.getByText('Target date: not set yet (when the resources are ready)')).toBeVisible();
  await expect(pat.getByText('no target date yet')).toBeVisible();
  // Its 3 things to buy on a tile, and its 4 tasks on another.
  await expect(pat.getByTestId('tile')).toHaveCount(2);
  await expect
    .poll(async () => {
      const plan = (await readAll('plans')).find((p) => p.data.title === 'Church building painting');
      return plan ? [plan.data.date, (await readAll(`plans/${plan.id}/tasks`)).map((t) => t.data.due)] : null;
    })
    .toEqual([null, Array(8).fill(null)]);
});

test('tasks as a tree: items under a task, what each needs, and % done from completed tasks', async ({
  browser,
}, info) => {
  const pat = await as(browser, info.project.use.baseURL, 'pat@example.com');
  await openPlanner(pat);
  await pat.getByRole('button', { name: '+ New plan' }).click();
  const dlg = pat.getByRole('dialog', { name: 'New plan' });
  await dlg.getByLabel('Start from').selectOption({ label: 'Blank plan' });
  await dlg.getByLabel('Event').fill('Youth rally');
  await dlg.getByLabel('Date').fill('2027-03-06');
  await dlg.getByRole('button', { name: 'Start planning' }).click();
  await expect(pat.getByRole('heading', { name: 'Youth rally' })).toBeVisible();
  await pat.getByRole('tab', { name: 'Tasks' }).click();

  // New tasks go in from "+ Task"; "Under" puts an item under a task.
  const add = async (title: string, under?: string, extra?: { budget?: string; time?: string; who?: string }) => {
    await home(pat);
    await pat.getByRole('button', { name: '+ New card' }).click();
    const d = pat.getByRole('dialog');
    if (under) await d.getByLabel('Under').selectOption({ label: under });
    await d.getByLabel(under ? 'Item' : 'Task', { exact: true }).fill(title);
    if (extra?.budget) await d.getByLabel('Budget (K)').fill(extra.budget);
    if (extra?.time) await d.getByLabel('Time').fill(extra.time);
    if (extra?.who) await pick(d, 'Resources (who)', extra.who);
    await d.getByRole('button', { name: 'Save' }).click();
    await expect(d).toHaveCount(0);
  };
  await add('Make programme');
  await add('Opening prayer', 'Make programme', { time: '19:00', who: 'Una Usher' });
  await add('Advertise');
  await add('Radio', 'Advertise', { budget: '300' });
  // In an opened tile, "Add to …" adds under it.
  await openTile(pat, 'Make programme');
  await pat.getByRole('button', { name: 'Add an item under Make programme' }).click();
  await pat.getByRole('dialog').getByLabel('Item', { exact: true }).fill('Opening remarks');
  await pat.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  const row = (t: string) => pat.getByTestId('task').filter({ hasText: t }).first();
  await expect(row('Opening prayer')).toContainText('Una Usher');
  await expect(row('Opening prayer')).toContainText('19:00');
  await home(pat);
  await openTile(pat, 'Advertise');
  await pat.getByRole('button', { name: 'Add an item under Advertise' }).click();
  await pat.getByRole('dialog').getByLabel('Item', { exact: true }).fill('Flyers');
  await pat.getByRole('dialog').getByLabel('Budget (K)').fill('150');
  await pat.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await row('Radio').getByRole('checkbox').check();
  await row('Flyers').getByRole('checkbox').check();
  await expect(pat.getByTestId('focus')).toContainText('2/2 done • 100% complete');
  await home(pat);
  // Each task with items is a tile, adding up its items.
  await expect(pat.getByTestId('tile')).toHaveCount(2);
  await expect(tile(pat, 'Advertise')).toContainText('2/2');
  await expect(tile(pat, 'Advertise')).toContainText('K 450.00');
  await expect(tile(pat, 'Make programme')).toContainText('0/2');
  // The plan: completed tasks out of all (the items at the ends of the branches).
  await expect(pat.getByTestId('task-progress')).toContainText('50% done · 2 of 4 tasks');
  await openTile(pat, 'Make programme');
  let card = await openCard(pat, 'Opening prayer');
  await card.getByRole('button', { name: 'Confirm ready' }).click();
  await expect(card.getByRole('button', { name: '✓ Confirmed' })).toBeVisible();
  await card.getByRole('button', { name: 'Close' }).click();
  await expect(row('Opening prayer')).toContainText('✓ Ready');
  await home(pat);

  await expect
    .poll(async () => {
      const plan = (await readAll('plans')).find((p) => p.data.title === 'Youth rally');
      if (!plan) return null;
      const ts = await readAll(`plans/${plan.id}/tasks`);
      const byId = new Map(ts.map((t) => [t.id, t.data]));
      return ts
        .map((t) => [String(t.data.title), t.data.parentId ? String(byId.get(String(t.data.parentId))?.title) : null])
        .sort();
    })
    .toEqual([
      ['Advertise', null],
      ['Flyers', 'Advertise'],
      ['Make programme', null],
      ['Opening prayer', 'Make programme'],
      ['Opening remarks', 'Make programme'],
      ['Radio', 'Advertise'],
    ]);

  // A card opens to its items; an item opens its details: the price (which is the quote), the
  // Elders' approval and what it cost; the card above rolls it up.
  await openTile(pat, 'Advertise');
  card = await openCard(pat, 'Radio');
  await expect(card.getByRole('navigation', { name: 'Path' })).toContainText('Youth rally');
  await expect(card.getByRole('navigation', { name: 'Path' })).toContainText('Advertise');
  await card.getByLabel('Where from (optional)').fill('Sol Radio rate card, 16 Dec');
  await card.getByRole('button', { name: 'Save price' }).click();
  await expect(card.getByRole('status')).toContainText('waiting for the Elders');
  await card.getByRole('button', { name: /Approve K 300.00/ }).click();
  await expect(card.getByRole('status')).toHaveText('Approved.');
  await card.getByLabel('Actual cost spent (K)').fill('280');
  await card.getByRole('button', { name: /Mark bought/ }).click();
  await expect(card).toContainText('Bought · Spent K 280.00');
  await card.getByRole('button', { name: 'Advertise' }).click();
  await expect(card).toContainText('Spent');
  await expect(card).toContainText('K 280.00');
  await card.getByRole('button', { name: 'Close' }).click();
  await home(pat);

  // The budget tab gathers the priced items from the tasks.
  await pat.getByRole('tab', { name: 'Budget' }).click();
  const lens = pat.getByTestId('wbs-budget-lens');
  await expect(lens).toContainText('Radio');
  await expect(lens).toContainText('Flyers');
  await expect(lens).toContainText('Spent K 280.00');
  await expect(pat.getByTestId('budget-group').filter({ hasText: 'Advertise' })).toContainText('Radio');

  // "Make programme" becomes the Order of Service: its run sheet sits above the tasks.
  await pat.getByRole('tab', { name: 'Tasks' }).click();
  card = await tileDetails(pat, 'Make programme');
  await card.getByRole('button', { name: 'Edit details' }).click();
  await pat.getByRole('dialog').getByLabel('Order of Service (Programme branch)').check();
  await pat.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await home(pat);
  await expect(pat.getByRole('heading', { name: 'Run sheet · Make programme' })).toBeVisible();
  await expect(pat.getByTestId('run-sheet')).toHaveText('1 of 2 confirmed ready · 0 done');
  const next = pat.getByTestId('up-next');
  await expect(next).toContainText('Opening prayer');
  await next.getByRole('button', { name: '✓ Done' }).click();
  await expect(next).toContainText('Opening remarks');
  await expect(next).toContainText('Not confirmed ready');
  // Months before the day there is no pacing to show.
  await expect(pat.getByTestId('run-pacing')).toHaveCount(0);
  await expect(pat.getByTestId('run-sheet')).toHaveText('1 of 2 confirmed ready · 1 done');
  await expect(tile(pat, 'Make programme')).toContainText('1/2');

  // Removing a task removes its items too (an Elder may, even an approved one): from its details.
  card = await tileDetails(pat, 'Advertise');
  await card.getByRole('button', { name: 'Remove Advertise' }).click();
  await card.getByRole('button', { name: 'Remove Advertise' }).click();
  await expect(pat.getByTestId('focus')).toHaveCount(0);
  await expect(pat.getByTestId('tile')).toHaveCount(1);
  await expect(pat.getByTestId('task-progress')).toContainText('50% done · 1 of 2 tasks');
  // The Planner list shows the server's summary of the plan, kept up to date from the tasks.
  await pat.getByRole('button', { name: '‹ All plans' }).click();
  // (1 of 2 done, nothing priced once Advertise is gone.)
  const listCard = pat.getByRole('button', { name: /Youth rally/ });
  await expect(listCard).not.toContainText('K 450.00', { timeout: 60_000 });
  await expect(listCard.getByTestId('plan-pct')).toHaveText('50% done');
});
